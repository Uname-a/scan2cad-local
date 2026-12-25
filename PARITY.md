<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Scan2CAD Local in place of QuickSurface Pro and Geomagic Design X: the plan

**What comes next, across every plan,** is in `FEATURES.md` under "The order now (24 December 2026)"; it goes before the order in this file.

Written 23 December 2026, on `dev` at `e53f0a7` (0.12.0, the engine pinned at
`e9fc3e7`). Ids `X1` to `X45`: the list, the contrast it comes from, and the
order.

**Built on 24 December:** X2 to X7, X10 and X11 (the app's half), X12, X16,
X29 and X40; what
each is and what it left is in [Where it stands](#where-it-stands). The "Now"
and "Missing" columns and the short version below are as of 23 December,
before these; "Parity at a glance" is brought up to date.

**Checked again the same day** against Studio's second build (the branch
`studio/merge` at `ca1fb3c`, which holds this plan and goes into `dev`; the
engine's pin is the same). `STUDIO.md` W41 to W72 are built there, among
them the five this plan put first: W60, W41, W42, W67 and W68. The "Now"
columns and the items below say so where it touches them, and X12 is put
right. None of X1 to X45 was built there then. Read in that branch's `STUDIO.md`,
`FEATURES.md`, `docs/studio-tools.md` and code; nothing was run for the
check.

**What was asked.** "I want to fully replace QuickSurface Pro and Geomagic
Design X in my workflow: what features, UI, mechanisms and control need to be
added to this program to fully cover my needs. Create a plan with all these
included, and fully expand and contrast the things that allow me to reverse
engineer items."

**What it rests on.**

- This app as it stands: `FEATURES.md`, `STUDIO.md` (W1 to W89), `ROADMAP.md`,
  `CLEANUP.md`, the ribbon's list (`server/public/studio/commands.js`), and
  the engine's own reference of its tools (`engine/plugins/reverse/guides/
  model-reference.md`, the Reverse engineer's and Mesh Tools' READMEs). Read
  in the code and the documents on the day; nothing was run for this plan.
- QuickSurface Pro 2027 (8.0, KVS) and Geomagic Design X 2026.2 (Hexagon's
  since April 2025; Go, Plus and Pro), from what could be read on the day
  ([Sources](#sources)). **Neither program was run.** How sure:
  - QuickSurface: its maker's product, comparison, price and what's-new
    pages, its brochure and the titles of its 95 tutorials. It has no
    written manual, so its commands' *names* are sure and their options
    mostly not.
  - Design X: its release notes for 2024.3 to 2026.2, its makers' table of
    the three plans (read off a PDF, so a row may be a column off), and its
    2014 user guide for what each command's options are. Hexagon's own
    product pages refused to be read.
  - A row below that names one of their commands is as those pages give
    it. Check it against the program before leaning on it, as
    `ROADMAP.md`'s parity table already says.
- Your work as the plans so far describe it: a Revopoint scanner, parts that
  are machined, turned, cast, moulded (the cap), bent from sheet, geared and
  now and then organic; Fusion and SOLIDWORKS as the CAD the part goes on to.
  If your work with the two programs has a habit this list does not name,
  X44 is where it is found.

**How each item is marked**, as in the other plans: where it is built (**app**
this repository, **engine** a Banana Scan pull request you merge, **both**) ·
size (**S** a day or less, **M** a few days, **L** a week or more) · priority
(**P1** you cannot do the job by hand without it, **P2** you can but slower
or worse than in the two programs, **P3** polish).

## The short version

1. **The app's own way stays, and is no longer its alone.** A scan dropped
   in becomes a part by itself (an AI model, or the built-in route with
   none), with proof against the scan. Design X makes you the modeller from
   the first click. QuickSurface gained the same idea in November 2026:
   QUICKSURFACE AI lets an outside assistant build the feature tree over
   MCP, for prismatic parts already aligned, nothing free-form. Replacing
   the two is not about that route: it is about the day the automatic part
   is wrong, or the part is one no model gets right, and you must do it by
   hand as you would there.
2. **By hand, the engine can already do most of what QuickSurface Pro does,
   and the window does not yet let you.** 29 kinds of feature, a sketch
   solver with relations and dimensions, sections fitted to lines and arcs,
   fitted surfaces, patch networks drawn patch by patch, rounds read off the
   scan, history with rollback. Studio reaches them through forms, and all
   seventy tools of its ribbon have been seen to give a right answer (W41).
   Since 23 December it also opens a scan with no part yet ("Model it by
   hand", W60), shows the scan under the sketch (W67), and drags an
   extrude's distance, a revolve's angle and a round's radius by a handle
   (W62). What is still missing is the rest of the *hands*: selecting on
   the scan, regions you can see and edit, picks made from regions, an
   alignment box, a deviation read-out that is always there.
3. **Against Design X the real gaps are five mechanisms**, in the order they
   hurt: regions as the thing everything is picked from (X4 to X6); the
   wizards that turn a region into a sketch and a feature in one box (X16);
   an automatic surface that always closes (X25); the surface tools worked
   by hand, trim, extend, fill, sew (X24); and LiveTransfer, the history
   rebuilt inside SOLIDWORKS with its sketches' relations (X36, X37).
4. **Against QuickSurface Pro the real gaps are three**: selecting an area of
   the mesh (brush, magic wand, lasso) and getting a primitive from it in
   two clicks (X3, X11); its free-form surface with a control cage that
   snaps to the mesh (X26, X27, of which the engine has the patch-by-patch
   half already); and its Live Deviation Analyzer, colours that follow
   every drag of an extrude, a loft or a round (X29).
5. **Some things will not be matched as they are, and the plan says so**
   ([What is not matched](#what-is-not-matched-and-why)): the Parasolid
   kernel both programs stand on (this app's is Open CASCADE, run in the
   engine's browser), so a few operations, face rounds, shells of awkward
   bodies, are weaker and will stay weaker; IGES (on hold by your decision);
   the history rebuilt inside NX, Creo and Inventor; other CAD programs'
   own files read in; scanning straight into the
   program (`CAPTURE.md`, set aside).
6. **The proof is a test, not a table**: seven parts of yours, each taken
   from its scan to a part in your CAD by hand in this app alone, timed, with
   every tool you reached for and did not find written down (X44). Done when
   you have gone a month of real jobs without opening either program.

## How the three programs turn a scan into a part

This is the heart of it: the mechanisms that make reverse engineering
possible at all, what each program's version of each is, and what that means
for this app. "Now" is this app on the day; "Missing" names the item.

### The idea behind each

| | Geomagic Design X | QuickSurface Pro | Scan2CAD Local |
|---|---|---|---|
| Who models | You, with wizards that propose | You, with fits that propose; since 2027 an outside AI assistant too, for prismatic parts | The app first; you after, or instead |
| What you pick from | **Regions**: the mesh cut into faces by kind before anything else | **A selection** painted or flooded on the mesh, then a fit | A point on the scan (the fit grows from it), a box, or a region the app found |
| What a part is | A full CAD history on a full CAD kernel (Parasolid): sketches, features, surfaces, as in SOLIDWORKS | A lighter history: primitives, section sketches, solids, free-form surfaces, trimmed against each other | A full history too (sketches with a solver, 29 kinds of feature, parameters), on Open CASCADE |
| How you know it is right | The Accuracy Analyzer, a dock always open: colours on bodies, whiskers on sketches | Deviation colours that move as you drag | The fit said after every change, a colour map, a review with the worst places, an inspection PDF |
| Where the part goes | LiveTransfer: the history rebuilt in SOLIDWORKS, NX, Creo and Inventor, pausing where a feature will not build; geometry alone to Fusion | QSConnect: the history into SOLIDWORKS and Inventor; STEP, IGES, Parasolid | STEP; a script that rebuilds it in FreeCAD, Fusion (an add-in too) and SOLIDWORKS (a macro, not yet run) |
| Its weight | Heavy: eleven tabs, seven modes, weeks to learn. The automatic tools (Auto Segment, the wizards, Auto Sketch, the Align Wizard) are in Pro alone: about $7,280 a year or $22,040 to keep, by resellers' pages | Light: one Main tab that is the order of the work. Pro €1,700 a year or €5,250 to keep, nothing held back | Lightest for a whole part; by hand, as light as its window is made. No seat to pay for |

The two programs agree on the order of the work, and so does every tutorial
written for either: **mesh ready → regions or a selection → align → reference
geometry → a section and a sketch on it → solid features → surfaces where
sketches stop → check against the scan → out to CAD.** The sections below
go down that order.

### 1 · The mesh made ready

*Why it matters.* Everything after is fitted to the mesh. A hole, a spike or
a doubled skin becomes a wrong plane or a sketch with a notch in it.

| | Design X | QuickSurface Pro | Now | Missing |
|---|---|---|---|---|
| Point clouds to a mesh | Its own tools: filter noise, sample, normals, triangulate; a Mesh Buildup Wizard from raw scans (Pro); LAS, E57 and more | PTX only; raw aligned scans merged and re-polygonized | Yes: nine cloud formats, wrapped or meshed on the engine, a cleanup page of its own (`CLEANUP.md`) | — |
| Healing | Healing Wizard: non-manifold, folded, dangling, crossing and small faces, small clusters and tunnels, each with its threshold | Prepare Scan, a guided wizard; floating outliers removed | Mesh Doctor, the scan check, repair before every run | — |
| Holes | By a sketch and a cut; no hole feature found on its pages | The same | A plain hole, a hole for a heat-set insert, a thread by its standard, the report's standard sizes; counterbored, countersunk and tapped as one, by its screw or read off the scan (X19) | Beyond both |
| Size | Decimate, Global Remesh (even triangles to an edge length), Subdivide | Polygon reduction | Reduce, densify, simplify to a count, an even remesh (X35) | — |
| Shape | Smooth, Smart Brush (smooth, clean, enhance, deform), Enhance Shape, Defeature, Remove Markers, Rewrap, Shrink Wrap | Smooth; De-feature, stamps and markers gone in one click | Smooth, smooth by brush, delete and fill, marker dots found and filled; in the engine also Magic extend, a wall moved, a bore resized, wrap; a feature taken off in one step, an edge sharpened (X35) | — |
| Edges of the mesh | Edit Boundaries; Split by a plane, a drawn line or an entity; Trim | Boundary edit (smooth, zip); a clipping box; the mesh split by primitives, a 3D sketch or surfaces | Cut at a plane, trim, a box to keep; an open edge smoothed, made a circle, straight or carried on; the mesh parted by a plane or a line clicked on it (X35) | Parted by a surface |
| Several scans | Align Between Scan Data, Merge, Combine, Average | N-point and global fine alignment, merge | Aligned by shape, three points, markers or hand; merged; refused rather than guessed | — |
| Where it is done | A Polygons tab in the same window as the modelling | The same window | The cleanup page, and a Mesh tab in Studio (X34) | — |

Here this app is about level with both; Design X's toolbox is the largest
of the three. What is missing is small and is mostly about *where*: in both programs you mend the mesh in
the window you model in, mid-job, when a sketch shows a notch.

### 2 · Regions, and selecting on the mesh

*Why it matters.* This is the mechanism the two programs differ on most, and
the one this app lacks most. A scan is a million triangles; a part is forty
faces. Something has to say which triangles are which face.

- **Design X: regions first.** Auto Segment (Pro) cuts the whole mesh into
  regions by curvature, with a sensitivity slider and the mesh's roughness
  estimated, and classifies each by its geometry (plane, cylinder, cone,
  sphere, torus, a surface of revolution, of extrusion, freeform: the list
  as I know it, not confirmed on a current page). The regions are objects:
  coloured on the mesh, kept, and edited by hand (Insert, Merge, Split,
  Separate, Enlarge, Shrink, Resegment). From then on *a region is what you
  click*: a plane is fitted to a region, a sketch plane taken from one, an
  extrude run "Up To Region", a surface fitted over one, a wizard fed with
  them. A right click on a region offers the feature its shape suggests
  (Quick Modeling). You rarely select triangles again.
- **QuickSurface: a selection, then a fit.** You paint with a brush, draw
  a freeform outline, or click with the magic wand, and extract what the
  selection is: a plane, a cylinder, a cone, a sphere, a revolved or an
  extruded surface, or a free-form patch. Pro also segments automatically
  by curvature, live. But its regions are not objects you edit and keep:
  the selection has done its work once the primitive exists. Faster on a
  simple part; on a part of sixty faces it is sixty selections.
- **Now.** The engine grows a fit from one clicked point (`element_fit`):
  no selection needed for a clean face, and no control when the fit runs
  across a blend onto the next face, except a box (`within`) typed in
  numbers. The app finds regions itself on every run (`regions.js`: flat,
  round, cone, sphere, freeform), colours the scan by them (the Faces tool)
  and offers "Make a feature here" on a click. But the regions cannot be
  edited, are not shown in Studio, and no tool takes one as its pick. The
  cleanup page has every selecting tool (rectangle, lasso, polygon, brush,
  piece, grow, shrink, seen or through), for deleting only.

| | Design X | QuickSurface Pro | Now | Missing |
|---|---|---|---|---|
| Segment the whole mesh | Auto Segment: sensitivity, roughness (Pro) | Automatic segmentation (Pro), not kept | Each run, fixed settings, main window only | X4 |
| Kinds named | Geometry Classification | By what you extract: plane, cylinder, cone, sphere, revolved, extruded, free-form | Flat, round, cone, sphere, freeform | Torus, extruded, revolved (X4) |
| Regions edited | Insert, merge, split, separate, enlarge, shrink, resegment | — | No | X5 |
| Select on the mesh | Line, rectangle, circle, polyline, freehand, paint brush, flood fill, by angle, extend to similar, to a sudden change, by smart selection; visible only or through | Brush, magic wand, freeform | On the cleanup page only (there on a mesh of 4.36 million triangles, W42) | X3 |
| Pick a region in a tool | Everywhere | The live selection | A point, a box | X6 |

Both ways are built (X3, X4 to X6): the selection because it is the quicker
for five faces, the regions because nothing else scales to fifty, and
because the wizards (X16) stand on them.

### 3 · Alignment

*Why it matters.* A sketch plane "square to Z" is only the part's own top
face if the part stands square. Every dimension, every pattern, every
symmetric feature is easier, and the CAD model that goes out has its origin
where a designer would have put it.

| | Design X | QuickSurface Pro | Now | Missing |
|---|---|---|---|---|
| A first guess | Align Wizard (Pro): candidate coordinate systems from the regions, ranked, to choose from | Quick Align (2027), one step | `align_auto`; Check the axes (up, long side); a scan that lies a few degrees askew read and stood square (W44) | — |
| By datums | Interactive Alignment, 3-2-1 (plane, vector, position) or X-Y-Z, each with a flip, a manipulator to drag | Align with primitives: a primary, a secondary and a third feature to the world; a manipulator | The engine's `align_datum` (plane, line, origin), by a form in Studio's All tools; in the main window the Axes tool lays the axes by a face picked to lie flat and a second for the front, and the part is then built again (W44) | A box in Studio with a live preview, a line and an origin too, nothing built again (X7) |
| By symmetry | A mirror plane found from a first guess and the mesh | Symmetry Plane, with its own colour map and fine tuning; Show Mirrored Points, the mirrored copy shown live | `align_symmetry`; a symmetry plane constructed | In the same box, the halves' agreement shown (X7) |
| To a CAD part | Quick Fit, Best Fit (whole or chosen faces, axes locked), Datum Match (Pro) | N points, then a fine alignment | Best fit (a STEP dropped with the scan, B3); from Studio by best fit, picked pairs or three datum faces (X9, built 24 December; the reference held by the engine since the 25th) | — |
| Again later | Any time: the model moves with the scan | Any time | The run's frame follows a re-alignment; in Studio what is modelled goes along, one undo step (X8) | — |
| Several frames | Coordinate systems as objects; export in any | — | Coordinate systems by name, a sketch on one, a STEP in any or in the scanner's own (X8); "keep the scanner's coordinates" for all the files | — |

### 4 · Reference geometry and fitted primitives

*Why it matters.* These are the bones: the plane a sketch lies on, the axis
a revolve turns about, the point a pattern counts from. The quality of a
reverse-engineered part is mostly the quality of the datums, and the
decision of which of them are *exact by intent* (this face is parallel to
that one; this bore is Ø8, not Ø8.03).

| | Design X | QuickSurface Pro | Now | Missing |
|---|---|---|---|---|
| Fitted to the scan | Plane, vector, point, coordinate system; solid and surface primitives (cylinder, cone, sphere, torus, box) found by themselves from regions, each arriving with a dimensioned sketch | Plane, cylinder, cone, sphere (no torus), and surfaces of extrusion and revolution, from a selection | Plane, cylinder, cone, sphere, torus, circle, point (`element_fit`), with outlier rejection, inside or outside, a radius range, an axis given | From a region or selection (X6) |
| Ways to make a plane | Some nineteen: offset, rotation, three points, the average of several, tangent, orthogonal, mirror, a line drawn across the view, the view's direction, the extreme position of the mesh | Constructed from primitives; the ways are not written down anywhere public | Twelve: offset by a distance or to a point, three points, mid-plane, at an angle, through a line and a point, a line and a plane, two lines, tangent to a ball or a round face, by numbers, symmetry; and planes square to a path | The mean of several, at the scan's extreme along a direction, drawn across the view (X10) |
| Ways to make an axis | Some seventeen: two planes, a cylinder's, a cone's, a slot's, **the revolving axis of a region, the extrusion axis of a region**, the axis of a pattern | Reference lines and points | Two points, a round element's axis, two planes, a plane's normal through a point, projected onto a plane, by numbers | The axis a region is turned about, the direction a region is pulled along (X10) |
| A fit held to an intent | On a fit: a fixed radius, an axis constraint, the outlier rule, the smallest or largest boundary; the fit's deviation shown on its preview | Auto constrain primitives: square, parallel, coincident between fitted primitives in one step | `orient { to, relation }` on a fit; the report's standard sizes; nominal values offered in sketches | — (X11, built in the app: relations and round numbers offered with their evidence and shown first; a cylinder of given numbers waits for the engine) |
| Primitives into a solid | Surfaces by kind, trimmed and sewn | **The core of its quick route**: primitives trimmed against each other into a body | `extract` makes an element a body; `trim` closes a set of surfaces into a solid | — (both seen to work from Studio, `docs/studio-tools.md`) |

The two finders in bold are Design X's quiet strength: point at the side of
a moulding and it tells you the direction it was pulled from the tool; point
at a turned face and it gives the axis. This app's built-in route tells a
turned part's axis for the whole part, and reads walls' lean against a pull
it is given, but finds neither for a region you point at. In the count of
ways to construct a plane, a line or a point the engine is already level
(thirty methods); in Studio they sit behind one "Construct" box with a list
of names.

### 5 · Sections and sketches

*Why it matters.* This is where a scan becomes design intent: a cut through
the mesh is a wobbly polyline; a sketch is six lines, two arcs, three
relations and four numbers a person chose. Both programs, and this one, do
it the same way in outline. The differences are in how much is done for you
and how well you can see what you are doing.

| | Design X | QuickSurface Pro | Now | Missing |
|---|---|---|---|---|
| Where the cut is | Mesh Sketch: a base plane and an offset set by an arrow or a number; a rotational method that turns the plane about an axis; several cuts in one sketch | Mesh section: a plane square to the world, on a primitive, a CAD face or a curve, dragged; stacked sections | In Studio a plane (X, Y, Z, a face of the part, a fitted plane, a region) or through an axis, moved by an arrow or an arc in the view, the cut drawn as it moves and its fitted pieces shown before the sketch is made; a band's outline and several levels in the same box (X12) | — |
| A silhouette | Silhouette Range: a slab of the mesh either side of the plane, its outline projected; a draft angle taken out of the section | Mesh Outline | *The outline of a band* in the box of *Sketch from the scan's cut* | Drawn while its depth is dragged |
| Auto-fit | The cut comes already cut into lines and arcs (a resolution slider); Auto Sketch (Pro) makes them a sketch with relations | Fit a line, an arc or a curve to picked points; Auto Sketcher; a Sketch Assistant; one stroke recognised as a rectangle, a slot or a hexagon | Yes: Fit all chains, a Detail slider, a tolerance, lines laid along the axes, corners joined, a spline through n points; a stroke along the cut recognised as a line, an arc, a curve, a circle, a rectangle, a slot or a hexagon (X13) | — |
| What you draw with | A full CAD sketcher: line, rectangle, polygon, circle and arc several ways, ellipse, slot, spline, text (Pro); fillet, chamfer, offset, trim, extend, split, convert entities, mirror, patterns, entities moved, turned and scaled | Corner Trim, Auto Fillet, trim, offset, mirror, patterns, other sketches projected | Line, rectangle, polygon, circle, arc, curve, slot and ellipse in the engine; trim, a corner round, patterns, an inset, edges projected; mirror, extend, split, a corner chamfer, an offset of chosen pieces, text (X13) | Pieces turned and scaled; an ellipse as one piece |
| Relations and sizes | A solver; Smart Dimension; coincident, perpendicular, concentric, tangent, mid point, equal, collinear and more | Constraints and dimensions (their names are not published) | A solver: coincident, level, upright, parallel, square, tangent, concentric, equal, on, in line, symmetric; length, radius, diameter, distance, angle, each a number or a parameter; relations the pieces *nearly* have offered with their evidence in sigmas | Its state seen (what is still free, in colour), sizes put on in one go, a round value taken by a key (X14) |
| Against the scan while sketching | Accuracy Analyzer: whiskers from each piece to the cut | The cut coloured, live | The cut coloured by how near the sketch lies; each fitted piece's own miss in numbers | — |
| The scan under the sketch | The mesh shaded behind the sheet, cut or whole | The same | Yes, since 23 December (`STUDIO.md` W67): the scan's triangles or its points under the sheet in both windows, all of it or what lies near the sheet, as strongly as wanted, turned to look, and a point taken from it | — |
| Curves not in a plane | 3D Sketch (free) and 3D Mesh Sketch (on the mesh): splines, sections, boundaries, intersections, projections, a feature line traced, the sharp edge two regions would meet in; helix and spiral | 3D Sketch on the mesh, blend curves, curves from boundaries, a helix with its pitch read from the scan | *Curve* on Studio's Reference tab: places clicked on the scan, a sharp edge, a rim, where two faces meet, a sketch projected, a tube's middle, beside another curve; it leads a sweep, a loft, a pattern and a cut | Helix and spiral as curves of their own; blend curves |

The fit itself is this app's strong point: neither program's pages describe
evidence like "these two lines are 0.4° from parallel, 1.3 sigmas: within
the noise". What is behind is the feel of the editor: an arrow in the view
and the tools of an afternoon's sketching. Seeing the mesh under the sheet
came with W67.

### 6 · Solid features, and the wizards

*Why it matters.* Most parts people reverse engineer are prismatic: plates,
brackets, housings, shafts. They are sketches extruded, revolved, cut,
rounded and patterned, and the speed of the job is the number of clicks from
"this face" to "this feature, to this depth, matching the scan".

| | Design X | QuickSurface Pro | Now | Missing |
|---|---|---|---|---|
| Extrude | Blind, through all, up to a vertex, a surface, a body or **a region**; a custom direction; **Extrusion Wizard** (Pro): side, top and bottom regions in; the plane, the sketch, the depth and the draft out, each with an Estimate button | Extruded feature; draft with a live angle; snapping | Every end condition, the scan's own face among them (`toScan`); draft; askew | The wizard (X16); a thin wall from an open profile (X19) |
| Revolve | Revolve Wizard: the axis and the half profile found | Yes | Yes, a coil too; the built-in route finds a turned part's axis and profile for the whole part | The wizard for a region (X16) |
| Sweep | Profile and path; Sweep Wizard (both found); **Pipe Wizard** from a seed on a tube | Sweep; Pipe (a curve and a radius) | One profile along a sketch's chain or a route with bend radii; a tube's centreline traced off the scan | Built: guide curves, twist, further sections, the pipe as one box (X16, X17) |
| Loft | Sections and guides; Loft Wizard: sections cut along a path by a count or by an allowed deviation | Loft and Blend with contact, tangent or curvature at the ends, sections weighted | Through sketches, or through planes it cuts and fits itself (`sections`, `fit.like`), with an inner twin for a wall | Built: guide curves, square or tangent at its ends, closed (X17); a weight at an end is the engine's, not in the box |
| Rounds | Constant, variable (a graph of the radius, **fitted to the mesh**), face round with a hold line, full round, conic | Round with a live analyser and an arrow to drag; variable and three-face; **the radius read from the scan** over a whole part (2026) | Constant, variable along an edge, and the radius read off the scan with its uncertainty (`radius: "fit"`, `reverse_body_fillet_read`); a whole face rounded, a round between two sets of faces | Corners set back, curvature-continuous: not in this kernel (X18) |
| Chamfer | Distance, angle and distance; the distance estimated from the mesh | Yes | The three kinds, and read off the scan; a countersink read | — |
| Holes | Hole with its standard forms | By sketch and cut | A plain hole, a thread by its standard, the report's standard sizes; every form as one feature, by its screw or read off the scan (X19) | — |
| Draft, shell, thicken | Draft about a neutral plane or a parting line, the angle estimated from the mesh; shell, thicken, offset (Plus and Pro) | Draft a face; shell; thicken and offset | Draft (the angle read off the scan), shell, thicken, offset; shell and thicken at the scan's own wall | Several thicknesses in one shell: built 25 December (X22) |
| Patterns, mirror | Linear, circular, along a curve (Pro); of faces; mirror | Linear, circular, mirror | Bodies in a row, a grid or round an axis; sketch pieces; mirror; the scan's repeats counted (`scan_pattern`) | Built: features repeated, along a curve, with gaps, straight from the count (X20) |
| Faces moved | Delete, move, replace, split face; **Refit**: the faces of a body brought in from CAD fitted to the scan again, tightly, loosely or left | Move, offset, draft a face; a surface extended | Move, delete (healed), replace, split, offset the body, split by a surface; a feature's own numbers fitted to the scan again | A face replaced by a fitted one, a face split, a surface carried on past its edge: built 24 December. A face untrimmed, a brought-in body's faces refitted: built 25 December (X21) |
| Special | Emboss, helix, spiral, unroll and roll (Pro) | Helix; roll and unroll; flatten with its strain | Wrap (emboss on a cylinder, cone or freeform), unroll, gear, thread, sheet with its flat pattern, a rib or a thin wall along a line, each with its draft (X19) | — |

The kinds are nearly all there. Both programs read a round's radius off the
scan, and Design X a chamfer's distance and a draft's angle too; what
neither gives is how sure the reading is, a gear, a thread by its standard,
or a hole matched to a screw. What Design X has and this app lacks is the
*wizard*: you click two regions and get a sketch and a feature you can then
edit. The built-in route is that wizard run over a whole part with nobody
watching; X16 puts the same reading under one click on one region.

### 7 · Surfaces

*Why it matters.* Where no sketch describes the shape, a moulded cover, a
handle, a casting's skin, a blade, the part is surfaces fitted to the scan.
This is where the two programs are furthest from each other, and where a
part takes a day instead of an hour.

There are four different mechanisms, and a program that replaces both needs
all four:

1. **One fitted surface** over one region (Design X: Mesh Fit; QuickSurface:
   Fit Surface). A B-spline pressed onto the triangles, larger than the
   region, to be trimmed by its neighbours. For a single dome or a gently
   curved wall. *Now:* yes (`surface`: a net of 3 to 20 each way, smoothness,
   stray points left out, the height direction set). QuickSurface's can be changed after
   the fit: its degree, its layout, its continuity. Its flow turned and its edges held
   tangent to what is beside it: built 25 December (X23).
2. **Surfaces trimmed and sewn by hand** (Design X: Trim, Extend, Untrim,
   Fill Face, Sew with tangent or curvature held, Solidify; QuickSurface:
   Trimming, where primitives and fitted surfaces cut each other, automatic
   or by hand, Quick Solidify, Fill Surface, Extend). This is
   how a part that is half prismatic and half free is closed into a solid.
   *Now:* `trim` closes a set of surfaces into a solid by itself, `split`
   cuts a body with surfaces and keeps a side, sheets join. *Missing:* doing
   it by eye, choosing the pieces; a surface carried on past its edge; a gap
   filled with a patch tangent to its neighbours (X24).
3. **Automatic surfacing of a whole mesh** (Design X: Auto Surface, with a
   mechanical and an organic mode, a target number of patches and a
   deviation preview; QuickSurface: Auto Freeform, the fewest patches,
   curvature held across them). One click, a closed NURBS body over
   a watertight mesh, always. Not editable in any useful way, but it is the
   answer for a sculpture, a bone, a casting to be machined round. *Now:*
   `reverse_network_auto` and `reverse_freeform_body`, which lay patches out
   along the creases and fit them together; honest about what they could not
   close (the sample bracket: 72 %). Run from Studio on 23 December: a
   pebble of 20,336 triangles covered in 13 s, all of it within tolerance;
   the whole test plate took 231 s, past the engine's own limit. Since
   25 December it closes every part tried (X25), thin ones less closely.
4. **Surfaces drawn by hand over the mesh**, patch by patch:
   - Design X calls it **Exact Surfacing** (Pro, a tab of its own): contour
     curves extracted or drawn on the mesh, a patch network constructed,
     its patch groups shuffled, patches relaxed and repaired, surfaces
     fitted to them. Control over where every patch edge runs.
   - QuickSurface's **Free Form** is its best-known tool, and Design X has
     nothing like it: four-sided surfaces whose control points snap to the
     mesh (Snap Mode, on or off), edges creased, surfaces merged, wrapped,
     sliced by planes, offset and thickened, and all of it a feature of the
     history that stays editable beside prismatic ones. As I know it from
     use elsewhere, not confirmed on its pages: loops added across a strip,
     an edge pulled out into a new row, one half mirrored.
   - *Now:* the engine's Patch network is built on QuickSurface's way of
     drawing (click a patch's corners, drag an edge out to make the next,
     C for a crease, the wheel for a strip's spans, tangent across every
     shared edge, G2 on request, creases suggested from the scan), in the
     engine's own window and, since 24 December, in Studio's view (X26).
     *Missing:* a body's edge as a boundary (X26); and the cage's controls:
     a loop put across a strip, symmetry, a patch let go of the scan (X27).

| | Design X | QuickSurface Pro | Now | Missing |
|---|---|---|---|---|
| One fitted surface | Mesh Fit | Fit Surface | Yes, its net seen on the scan, turned, its edges held to a face | |
| Trim, extend, fill, sew by hand | A full set | Trim by picking pieces | Cut, filled, offset and sewn by hand; the pieces of a cut shown, each clicked to keep or drop | X24 |
| Automatic, always closed | Auto Surface | Automatic surface | Closes nearly every part tried; a moulded cap at 0.05 mm was not done in three minutes | Thin parts less closely, minutes on large ones (X25) |
| Drawn patch by patch | Exact Surfacing | Free Form | Yes, in Studio's view | A body's edge as a boundary (X26); X27 |
| Free and prismatic in one part | Hybrid modelling, with the same kernel | Its usual way | Freeform pieces on a base of profiles (`ROADMAP.md` A6) | X28 |
| Smoothness shown | Continuity, curvature, zebra in the analyzer | Zebra, curvature | The worst angle and gap of a network, in numbers; curvature on the scan; on the body, curvature, stripes and each edge's angle and bends | — (X30, built) |

### 8 · Checking against the scan

*Why it matters.* It is the only thing that separates reverse engineering
from drawing a similar part. Both programs make it constant: you never ask
for the deviation, it is on the screen.

| | Design X | QuickSurface Pro | Now | Missing |
|---|---|---|---|---|
| Body against the scan | Accuracy Analyzer, a dock, live while a command previews: colours or vectors, a tolerance band, in-tolerance hidden | Live Deviation Analyzer: deviation shown during extrude, loft, round and shell, with pass or fail | A colour map with tolerance and range; the share within tolerance said after every change in Studio; a review that ranks the worst places; volume missing and extra; by feature | — (X29, built: a dock with a histogram, live while an extrude, a revolve or a round is dragged; the other tools when the drag rests) |
| Sketch against the cut | Whiskers | Colours | Colours, and numbers per piece | — |
| The body's own shape | Curvature, continuity along edges (contact, tangent, curvature), environment mapping, draft against a pull direction, torsion of curves, open ends of a sketch | Zebra, curvature, a draft analyser, straightness | A body check (slivers, steps, near-parallel faces, a STEP round trip); the Shape panel: curvature, stripes, a mirrored room, continuity at each edge, draft and undercut, wall thickness | Torsion and straightness of curves; the open ends of a sketch as a look of their own (X30 is built but for these) |
| Measuring | Distance, angle, radius, between anything | The same | Distance, angle, radius by points; dimensions between fitted elements with limits, and their form and orientation (flatness, roundness, parallelism, coaxiality); a probe of the body; between any two things picked on scan or part, both values side by side, pinned as a tag and in the PDF (X31, built 24 December) | — |
| A report | Publish to PDF, screen captures; inspection is another product (Control X) | None found | An inspection PDF with the places numbered, sizes against standards, where each face comes from | — (and `ROADMAP.md` B7 for datums and limits) |

In what it measures this app is ahead: neither program says "measured,
partial or inferred" per face, ranks the places, gives the uncertainty of a
number read off the scan, or writes the report. It is behind in presence:
in both, the colours are there while you drag.

### 9 · History and parameters

| | Design X | QuickSurface Pro | Now | Missing |
|---|---|---|---|---|
| A feature tree | Yes: a feature tree over a model tree; edit, suppress, roll back and forward, an error list | Objects over History, a tick per feature to switch it off; no reordering found | Yes: edit by double click, suppress, delete, move, roll back, failed features named with why | Dragged, grouped, parents and children shown, rebuilds held (X32) |
| Parameters | Dimensions; arithmetic in a field since 2026.1; no named values found | Dimensions; none found | Named parameters, expressions in every number field, changed from the main window, by an AI model in words, or by an agent; variants of one part from a table (X33) | — |
| Undo | Yes | Yes | Yes: the engine's in Studio; Ctrl + Z and Ctrl + Y in every tool of the main window (W50); versions of the part kept, and changes not sent yet kept with it (W54) | — |

### 10 · Out to CAD

*Why it matters.* The part is rarely finished in the reverse-engineering
program. It goes on to be changed, drawn and made, and a dead solid cannot
be changed.

| | Design X | QuickSurface Pro | Now | Missing |
|---|---|---|---|---|
| Neutral files | STEP, IGES; Parasolid, ACIS and CATIA (Pro) | STEP, IGES, Parasolid (Pro); DXF | STEP (read back and checked; its bodies, solids or surfaces, AP214 or AP242, names, colours and unit chosen: X39), STL, 3MF, DXF | IGES (`ROADMAP.md` D3, on hold); Parasolid (not matched) |
| The history rebuilt in CAD | **LiveTransfer** to SOLIDWORKS, NX, Creo and Inventor through each one's own interface: features, sketches, dimensions; it pauses at a feature it cannot build, you make that one by hand, it goes on | QSConnect to SOLIDWORKS and Inventor, the whole tree | A FreeCAD macro, a Fusion script and add-in (run and proven on three bench parts), a SOLIDWORKS macro (written, **never run**). What FreeCAD and Fusion cannot build comes in as its body (X38; in Fusion not run). Sketches go over as geometry; parameters drive extrudes, rounds and chamfers only | SOLIDWORKS proven and live (X36); relations and dimensions carried (X37) |
| What does not transfer | Patterned faces and more, by its own release notes; to Fusion geometry only, no history | Not said | In FreeCAD and Fusion a body in its place, said which (X38); the SOLIDWORKS macro names it and stops short | X36 |

### 11 · The window and its controls

| | Design X | QuickSurface Pro | Now (Studio) | Missing |
|---|---|---|---|---|
| Layout | Eleven tabs (Home, LiveCapture, Points, Polygons, Region, Alignment, Sketch, 3D Sketch, Model, Exact Surfacing); seven modes that swap the tools; a feature tree over a model tree; docks for display, properties, the analyzer, the colour bar, errors | Ten tabs with a Main tab in the order of the work (scan data, primitives, align, cross sections, surfacing, freeform, analysis, export); Objects over History; a tool's box over the view | QuickSurface's layout whole (`STUDIO.md`): ribbon with Main first, objects over history, the tool's box, the colour bar, the buttons for what is picked | — (Regions, Reference and Mesh tabs: X4, X7, X34) |
| What a click takes | A selection filter bar (regions, faces, edges, bodies, sketches…), several selecting shapes, seen only or through | Brush, lasso, flood on the mesh; faces and edges on bodies | A face, an edge, a point on the scan, an element, a sketch by its lines, a corner, a body, a region, with buttons and a right-click menu for what it is (W49); a filter bar, a window by Shift + drag, a list of what lies under the pointer, an edge's chain and loop (X40); selecting on the scan (X3) | A lasso for faces and edges |
| A tool's main number | Typed, and dragged by a handle | Dragged by a handle | Typed; dragged by a handle for an extrude's distance, a revolve's angle and a round's radius (W62: a light ghost follows the drag, the engine builds when it rests) | A handle for the other extrudes and a coil (`STUDIO.md` W78) |
| What is shown | Each object's look and transparency; the mesh shaded, as regions, as curvature, as points | Transparency, the mesh's look | Ticks to show and hide; faces, deviation or scan; a cutaway with its face filled and hatched, dragged by a handle or set on a face (W43); a flat view (W51); a look per object and the scan's looks, one thing alone, two views, views kept by name (X41, built 24 December) | — |
| Mouse and keys | Its own mouse scheme with an overlay that shows it; documented keys (Ctrl+Space repeats the last command, Alt+1 to 7 the views, F5 to F9 the mesh's looks) | Its own; published nowhere in text | Mouse as this app, Fusion, SOLIDWORKS or FreeCAD; keys for Extrude, Hole, Measure, Move a face and Round, Enter for the last tool again (W63) | The two programs' own mouse schemes, keys you set (X42) |
| Finding a tool | Menus and tabs | The ribbon | The ribbon, All tools, Ctrl+K | A page that says where each of their commands is here (X45) |
| Size it holds | Very large meshes and clouds, scans kept on disk until wanted | "About 100 million triangles", by its maker | The cleanup page selects on a mesh of 4.36 million triangles (W42). Studio opens that mesh in 12 s (35 s before) and turns it at 144 frames a second, a plane at a click in under 0.8 s; one of 10 million opens in 20 s, a plane in 2.5 to 2.8 s; preparing a scan thins it to 400,000 triangles unless that setting is raised | X1 |

## Parity at a glance

`yes` has it · `part` some of it · `—` not at all. The last column is this
app once the P1 and P2 items here are built.

| Mechanism | Design X | QuickSurface Pro | Now | After |
|---|---|---|---|---|
| A part made with nobody modelling | — | part (QUICKSURFACE AI, 2027: prismatic, aligned first, an outside assistant) | yes | yes |
| Model by hand from an empty tree | yes | yes | yes (W60, 23 December) | yes |
| Mesh repair and editing | yes | yes | yes (X34) | yes |
| Selecting on the mesh while modelling | yes | yes | yes (X3) | yes |
| Regions: automatic, edited, picked from | yes | part (automatic, not kept) | yes (X4 to X6) | yes |
| Alignment by datums, live | yes | yes | yes, before modelling (X7) | yes |
| Reference geometry, the full set | yes | part | yes (X10) | yes |
| Fits held to relations and round values | yes | part | part | yes |
| Section sketch, auto-fitted | yes | yes | yes | yes |
| A sketcher's full tool set | yes | part | part | yes |
| The scan under the sketch | yes | yes | yes (W67, 23 December) | yes |
| Curves in 3D on the mesh | yes | yes | part | yes |
| Wizards from regions | yes | — | yes, but rounds, chamfers and a box (X16) | yes |
| Extrude, revolve, pattern, mirror, draft, shell | yes | yes | yes | yes |
| Sweep and loft with guides | yes | part | part | yes |
| Rounds read off the scan | yes | yes | yes | yes |
| Face and full rounds | yes | part (three-face) | — | part |
| One fitted surface | yes | yes | yes | yes |
| Trim, extend, fill, sew by hand | yes | yes | part | yes |
| Automatic surface, always closed | yes | yes | part | yes |
| Patches drawn by hand | yes | yes | part (engine's window) | yes |
| A free-form cage | — | yes | — | part |
| Deviation always on screen | yes | yes | part | yes |
| Curvature, zebra, continuity on the body | yes | yes | — | yes |
| History: edit, suppress, reorder, roll back | yes | part | yes | yes |
| Named parameters and expressions | part | — | yes | yes |
| History into SOLIDWORKS | yes | yes | written, not run | yes |
| History into Fusion and FreeCAD | — | — | yes | yes |
| History into NX, Creo, Inventor | yes | Inventor | — | — |
| Other CAD programs' own files read in | yes (Pro) | — | — | — |
| A body from CAD refitted to the scan | yes | — | part | yes |
| IGES, Parasolid | yes | yes | — | — (on hold) |
| Scanning into the program | yes | — | — | — (`CAPTURE.md`) |
| Inspection report, faces measured or inferred | part (a PDF of views) | — | yes | yes |
| Sheet metal flat pattern, gears, threads read | part (unroll) | part (flatten, unroll, a helix) | yes | yes |
| Driven by an AI model or your own agent | — (its assistant answers questions) | yes, prismatic parts (2027) | yes | yes |

## The items

Items already in another plan are named by their own ids and not repeated:
this plan leans on them and says where.

### Phase 0 · The ground everything else stands on

Listed in `STUDIO.md`, first in this plan as it was written, and **built on
23 December**. `STUDIO.md`'s table "Where it stands" says for each what was
seen and what was not tried.

- **`STUDIO.md` W60 · Studio on a scan with no part yet: built.** New scan
  has "Model it by hand" (Engineer, under More details). The scan is
  prepared, Studio opens on it with nothing modelled, and "Update the part"
  ends it in the same checks, files and report as any run, no AI model
  asked. One part was modelled by hand to its end on the fulcrum's scan
  (sketches from the scan's cut, two extrudes, a chamfer, a draft: 77.1 %).
  Every item below stands on it.
- **`STUDIO.md` W41 · Every tool of the ribbon seen to work: done.** 70 of
  70 gave a right answer on a made-up plate (`docs/studio-tools.md`), shell,
  sweep, surface, thicken and freeform among them; fourteen were also run
  to OK in the page. The script is run again when the engine moves.
- **`STUDIO.md` W68** (a step that never comes back: the engine's page
  freezes, which is now noticed in under half a minute, and the work goes
  on once from its last save) and **W42** (selecting on 4.36 million
  triangles, on the cleanup page; X3 brings it to Studio): **built.**
- Left open there, and in this plan's way: the built desktop app is not tried
  (W82). W88 (a run goes on after up to three freezes) and W78 (the last
  handles) were built on 24 December.

New:

- **X1 · both · L · P1 · A scan of millions of triangles in Studio.** QuickSurface's
  maker says "about 100 million triangles"; Design X keeps scans on disk
  until they are wanted. Here, since W42, the cleanup page selects on the
  Revo mesh of 4.36 million triangles (a lasso in 0.65 to 0.82 s, the brush
  at 144 frames a second, on an RTX 5070 Ti), and Studio opened that mesh
  in 35 s, a cut in its sketch editor taking 8 s and more (W67). Preparing
  a scan still thins it to 400,000 triangles unless that setting is raised,
  and the engine works in a browser's memory. Measure first what is not
  known on that mesh in Studio: frames a second while turning, the time of
  a plane fit, a region grow, a fitted surface, and the memory at each.
  Then: the view draws a thinned mesh while it moves and the full one when
  it rests; picks and fits always read the full mesh; what is too slow goes
  to a worker or the card (`GPU.md` GP26, GP27). *Done when:* that mesh
  opens in Studio in under 20 s, turns at 30 frames a second, a click to a
  fitted plane takes under 2 s, and a mesh of 10 million either works or is
  refused in words before anything is lost; the figures in
  `docs/cleanup-measurements.md`. **Measured 24 December** (its section
  14): that mesh opens in 11 to 12 s, turns at 144 frames a second and gives
  a plane at a click in 0.35 to 0.79 s; a made-up mesh of 10 million opens in
  19.6 s, turns as fast and works whole, a plane at a click taking 2.5 to
  2.8 s. So the thinned view while it moves is not needed on that card. **Mended the
  same day** (section 14's second table): on the 4.36 million an extrude,
  built and measured, 18 s before and 1.3 after, the next sketch 15 and 1.0,
  a plane fitted to a selection of a million triangles 4 to 5 and 1.1; on the
  10 million an extrude 9.5 s after opening and 1.5 later, a click's plane 1.5
  and 2.0 s. What is left is the engine's (`FEATURES.md`, its table of the
  engine, 6).
- **X2 · app · S · P1 · The kernel's refusals, counted: built 24 December.** Both programs
  stand on Parasolid; this app on Open CASCADE, which refuses or fails more
  often on rounds, shells, offsets and booleans of touching faces. Which of
  those matter is not known. Since 23 December Studio says a refusal
  plainly, once and at the field it is about, and takes back a step that
  did not build (`studio/plaintext.js`); none is kept or counted. Every
  refusal and failed feature in Studio is
  kept in a file beside the part (the tool, its fields, the engine's words,
  the time taken), nothing sent anywhere, and Help has "Refusals" to read
  and export them. The engine's work in X17, X18, X21 and X24 is then aimed
  at what fails most on your parts. Built as said (`server/src/studiorefusals.js`,
  `studio-refusals.jsonl` beside the part, Help › Refusals in Engineer, a CSV);
  a feature a later step broke and an engine that stopped answering are kept
  too, and a step the AI model or an agent made says so. *Done when:* after X44's seven parts the
  list says which five operations failed most, with a part for each.

### Phase 1 · Reading the scan: select, regions, align, datums

- **X3 · app · M · P1 · Selecting on the scan, in Studio: built 24
  December.** The cleanup
  page's selecting tools (`server/public/clean/`, `src/cloud/select.js`,
  `triangles.js`, and `mesh/meshselect.js` with its worker, which answer
  on 4.36 million triangles since W42) on Studio's scan: rectangle, lasso,
  polygon, a brush with
  a size, piece, grow and shrink, seen only or through, a shape adds and
  Ctrl + Shift takes away, the view moving under every tool as there. New
  for this: **Flood**, a click takes everything joined to the point whose
  normal turns less than a set angle from its neighbour, stopping at
  creases, with the angle on the wheel while the button is held
  (QuickSurface's flood; Design X's Extend to Similar). The selection is a
  thing of the session: it has a count and an area in the foot line, it is
  what "Fit a plane" and its kin take when one exists
  (`element_fit_marked`), and it can be kept as a region (X5). *Done when:*
  on the bracket, a flood click on each of its faces selects that face and
  no other at the default angle, and plane, cylinder and cone are each two
  clicks: flood, fit.
- **X4 · both · L · P1 · Regions as objects: built 24 December.** A **Regions** tab and a
  Regions folder under Objects. **Segment** cuts the whole scan into regions
  with one slider (coarse to fine, the engine's `maxDeg` and `maxRms` behind
  it), drawn live on the scan in a colour each, named by kind: flat, round
  (cylinder), cone, ball, ring (torus), pulled (a surface of extrusion),
  turned (a surface of revolution), free. The app's `regions.js` has the
  first four and free; ring, pulled and turned are new, and need the
  engine's `scan_segment` to answer classes beside planes (the app works a
  round run's axis out from flat strips today, which is the wrong end to do
  it from). Each region lists its kind, area, noise, and its neighbours
  with the angle between (a crease or a smooth join). Kept with the part.
  The automatic routes read the same regions, so what you correct by hand
  is what a later run starts from. *Done when:* on the eight bench parts 95 %
  of the scan's area lies in a region of the right kind at the default
  setting, the moulded cover's drafted walls are "pulled" with their pull
  direction, the shaft's steps "turned" about one axis, and a change of the
  slider redraws in under 2 s on a scan of a million triangles.
- **X5 · app · M · P1 · Regions edited by hand: built 24 December.**
  On a region picked, or a
  selection: **Merge** (two regions one), **Split** (by a line drawn across
  it, or by the selection), **New from the selection**, **Add to** and
  **Take from** with the brush, **Grow** and **Shrink** by a ring of
  triangles, **Set its kind** (the app thought a shallow cone flat),
  **Delete** (its triangles belong to none). Undo as any step. *Done when:*
  a blend the segmenting gave to the face beside it is split off and made a
  region of its own in three clicks, and the two faces' fits improve by the
  numbers the Regions list shows. Split by a line built 24 December too.
- **X6 · app · M · P1 · A region is a pick, everywhere: built 24
  December.** Every Pick button
  that takes a place on the scan takes a region (or several): the fits of
  the Reference tab (the region's points fitted, not grown from a seed), a
  sketch's plane (a flat region: the plane through it), a fitted surface's
  region (in place of a typed box), a wrap's region, a hole's axis (a round
  region), the wizards (X16). And the other way round, as the picked-thing
  buttons already work for a sketch or a face: a region clicked with no tool
  open offers what its kind suggests: flat → Plane, Sketch on it, Extrude
  up to it; round → Cylinder, Axis, Hole, Boss; turned → Axis, Revolve;
  pulled → Direction, Extrude; free → Fit a surface (Design X's Quick
  Modeling, on a right click). Studio's buttons for what is picked and its
  right-click menu (W49) do this already for a face, an edge, a sketch and
  a fitted element; a region is the kind they lack. *Done when:* the bench
  plate is modelled from an empty tree with no number typed for any plane,
  axis or box.
- **X7 · app · M · P1 · Alignment, in a box with the result live:
  built 24 December.** An
  **Align** group on the Main tab, first in the order of the work. One box,
  three rows, as both programs have it: a plane (or flat region, or three
  points) and the axis it faces; a line (an axis, an edge, two points, a
  second plane) and the axis it runs along; a point (a centre, a corner)
  for the origin. As each row is filled the scan turns to where it would
  stand and a triad shows X, Y and Z; OK keeps it (`align_datum`). Beside
  it **Quick** (`align_auto`, the largest face down, as "Check the axes"
  does), **By symmetry** (`align_symmetry`, the mirror plane shown first
  with how well the two halves agree), and **Undo the alignment**
  (`align_clear`). The main window's Axes tool has the first row already:
  a face picked to lie flat and a second for the front, and a scan lying
  askew stood square (`STUDIO.md` W44, `server/src/axes.js`, `askew.js`);
  but the part is then built again, some 8 minutes by the built-in route.
  This box is those picks and the rest in Studio, with nothing built
  again. What the engine says about a datum that leaves a
  coordinate open ("the origin sets only Y") is said in the box. *Done
  when:* the fridge bracket is set on its mounting face, its long edge
  along X and a hole at zero in under a minute, and the same picks typed
  into `align_datum` give the same frame to the last digit.
- **X8 · engine · M · P2 · Aligned again after modelling has begun, and
  more than one frame: built 25 December.** Before it a part open in Studio kept its features
  where they were when the scan is re-aligned under it. Both programs move
  scan and model together. `align_datum` gains `carry: true`: every feature,
  element, section and note moves with the scan, one undo step. And named
  **coordinate systems** as reference objects (made as X7 makes an
  alignment, without moving anything): a sketch can be dimensioned to one,
  and the STEP written in one (X39), which is how a part modelled square to
  its own faces goes back into the assembly's frame. *Done when:* the plate,
  modelled, then re-aligned to a hole's centre, fits the scan to the same
  figure as before, and its STEP in a second frame lands on the scanner's
  coordinates.
- **X9 · app · M · P2 · Aligned to a CAD part or another scan, from
  Studio: built 24 December.** "Import a STEP" as a **reference**, not as bodies: the scan is
  laid on it by best fit (`deviation_align`, there), by three or more pairs
  of points clicked on each, or by datums picked on its faces (the
  mechanism of `ROADMAP.md` B7). For the job both programs call "update the
  CAD to as built": you model against the old part and the scan at once.
  *Done when:* the M12's scan, turned and moved, is laid on its STEP by
  three pairs within 0.05 mm of the best fit. Seen: turned by 50° and moved by
  86 mm, laid by three pairs clicked in the window it stands 0.022 mm at the
  most from the best fit, in 2 s; by three of the STEP's faces 0.002 mm. Under
  Scan, *On a CAD part or scan*. Since 25 December the engine holds the
  reference beside the part (server/src/studiobeside.js; its row 9 in
  `FEATURES.md`): opening it, laying the scan on it, moving it and taking it
  away are steps of the history, one for all a box did, and the project keeps
  it. *Compare* reads the scan or the part against it by the engine's own
  numbers, with its picture, and leaves the part's own comparison alone. The
  close fit is the engine's too (server/src/studiolay.js). Which way round, with nothing
  said, the app still looks for itself, and the engine only where the app finds
  nothing sure; three faces, and pairs with no fit after them, are the app's
  too: `docs/studio-tools.md` has the numbers. Where a part is modelled already
  the reference moves to the scan instead: a copy of its triangles then, as the
  engine takes no word on where it stands. One the scan was laid on goes along
  when the scan is aligned again, and back with Undo; one that was not stays as
  its file has it, or goes with the part once something is modelled. A mesh is
  read in mm, cm, m or inches, and the box asks where the sizes are a unit
  apart; it says so where the mirror image would lie closer, and where the two
  hands differ by less than the scan tells. A part saved
  before opens with its reference where it stood. The same scan in another place
  is a reference as well (0.0001 mm off). Not there: a cutaway leaves the reference whole, no tool
  picks its faces to build on (*Import a STEP* brings it in as bodies for that),
  and the scan in the view is not coloured by it, for the engine gives those
  readings as a picture alone. Three faces is a STEP file's alone, and says so.
- **X10 · both · M · P1 · Reference geometry: the finders, and the last
  few methods: the app's half built 24 December, and four of the methods in
  the engine.** The engine constructs planes fourteen ways, lines seven and
  points nine (`element_construct`; Studio's Construct lists them): with
  `365280f` the mean of several planes (`plane-mean`), a line parallel to
  another through a point (`line-parallel-point`), and the scan's furthest
  point, or a plane there (`point-furthest`, `plane-furthest`), each
  following what it is made from. The clicks of `refer.js` make them so too
  (24 December): they were elements of numbers before. The finders for a
  region's axis and its pull direction, and a plane from a line drawn across
  the view, are the engine's too since 25 December (`1aa1b48`), and go along
  with the scan. What it lacked against Design X:
  - **The axis a region is turned about** and **the direction a region is
    pulled along** (the two finders of section 4). For a whole part the
    app tells a turned one by its sides' normals all running through one
    line, and reads the walls' lean against a pull it is given
    (`walldraft.js`, `scan_draft`); a finder aimed at one region, in the
    engine, is new. X16's wizards stand on both.
  - Planes: the mean of several planes; at the scan's furthest point along
    a direction (the top of a dome, the end of a casting); from the view (a
    line drawn across the screen, the plane seen edge on). Points: the
    scan's furthest point along a direction. Lines: through a point
    parallel to another.
  - Each made thing remembers what it was made from and follows it (an
    offset plane moves with its parent), as features do.
  - In Studio, each method on the Reference tab as a button with a small
    picture of what it takes, not one "Construct" box with a list of
    thirty names; the method is chosen for you from what is picked (two
    planes picked: their mid-plane, or the line where they meet).

  *Done when:* each new method has a test in the engine against a made-up
  scan with the true answer known, the pull direction of the moulded cover
  is found within 0.2° from one wall region, the shaft's axis within
  0.02 mm from one step's region, and two planes picked in Studio offer
  their mid-plane and their line without a list being opened.
- **X11 · both · M · P1 · Fits held to an intent, and round numbers: the
  app's half built 24 December.** The
  engine's fits take `orient` (parallel or square to something) already.
  Added: a cylinder, cone or sphere at a **given radius**; **coaxial** with
  an axis; **through** a point; a plane at a **given distance** from
  another; a cone at a given angle. In the box, each fit shows the free
  fit's number beside the nearest round value and the nearest standard
  (the report's tables: "7.96 · Ø8 · M8 clearance is 8.4") with how many
  sigmas off each is, and a click takes one. **Relate them**: fitted things that are
  nearly parallel, square, in one plane or on one axis are offered with
  their evidence, as a sketch's pieces are, and taken together in one step
  (QuickSurface's Auto constrain primitives). The fit is drawn on the scan
  before it is kept, the scan under it coloured by its miss, with the form
  error, the share of the region it covers and a small histogram. *Done
  when:* on the flange, the bolt holes fitted free differ from each other
  by the scan's noise; fitted "equal, Ø6.6, on one circle about the bore"
  they are exact, every hole's miss is under the noise, and the box said so
  before OK.

### Phase 2 · Sketching on the scan

Listed in `STUDIO.md` and built on 23 December: **W67** (the scan shown
under the sketch in both windows, a point taken from it) and **W70** (a
sketch on a fitted plane or on a face of the part opens over its cut).

- **X12 · app · M · P1 · A sketch from the scan, one box, dragged:
  built 24 December.**
  "Sketch from the scan's cut" in Studio has a plane, a slider and a number
  for the distance along it, the cut drawn in the view as it moves, a
  tolerance, the fitted pieces shown, and "Other side" on a face or a
  fitted plane (`studio/sketch-cut.js`). This plan first said it cut only
  once a height was typed: that was wrong. What the box still lacks:
  - *Where:* a region as its plane (X6), and an arrow in the view that
    drags the plane along its normal, in place of the slider in the box, so
    the hand stays on the part. Or *through an axis*, with an arc to drag
    its angle, for a turned part's half profile.
  - *What:* the **cut** at the plane; or the **outline** of a band of the
    scan either side of it (a depth, dragged), for walls that lean or are
    rounded at the plane (the engine's `through` and shadow sections); or
    **several levels** laid on one sheet.
  - *How fine:* the Detail slider and tolerance of the engine's fit, the
    pieces redrawn as it moves.
  - OK makes the sketch with its fitted pieces, relations within the noise
    taken if ticked.

  *Done when:* the bracket's side profile is a closed sketch in four
  actions (pick the face, drag in, OK, Done), and the cut follows the arrow
  at 15 frames a second on a scan of a million triangles.
- **X13 · both · L · P1 · The sketch editor's missing tools.** The editor
  (`server/public/sketcher.js`) has line, rectangle, arc, circle, curve,
  construction, trim, a corner round, relations by button, dimensions and,
  since W67, a point taken from the scan.
  To add, each as a tool with a key: **mirror** about a line (the copies
  held symmetric); **offset** of picked pieces by a distance (the engine's
  `inset` moves a whole profile only); **extend** to the next piece;
  **split** at a point; a corner **chamfer**; **slot**, **polygon** and
  **ellipse** (the engine draws them; the editor has no button);
  **pattern** in a row and round a point (the engine's, no button);
  **project** a body's edges and **cut the body** at the sheet (the
  engine's `project`); **fit here**: drag along a stretch of the cut and
  get a line, an arc or a curve through just that stretch (the engine's
  `fit.within`); **text** (engine: outlines from a font, for a part number
  embossed); a **stroke** drawn along the cut recognised as a rectangle, a
  slot or a hexagon and made as one (QuickSurface's; the engine's fit
  already answers "not round: 6 flats"). *Done when:* the fulcrum's profile is redrawn from nothing in
  the editor using mirror, offset and a slot, and builds the same solid.
- **X14 · app · M · P2 · A sketch's state seen, and sized in one go.** As
  CAD sketchers show it: pieces still free in one colour, held in another,
  over-held in red (`solve.underConstrained` says which); a count in the
  bar ("3 free"). **Size it all** puts on the dimensions that are missing,
  each at the round value within the noise where there is one and at the
  measured value where there is not, the round ones marked so you can see
  what was assumed. On a dimension, Tab steps through "as measured · round
  · standard". Relations the pieces nearly have (`reverse_sketch_candidates`)
  are drawn as faint marks on the sheet to click, not only listed. *Done
  when:* the plate's outline goes from fitted to fully held in two clicks,
  and every assumed value is in the report's list of what was chosen.
- **X15 · engine · L · P2 · Curves in 3D on the scan: built 25 December.** A feature kind
  `curve`: a spline through points clicked on the scan (each kept on it);
  along a crease the scan has (`reverse_network_suggest_creases` finds
  them); along a region's rim; along the
  sharp edge two regions would meet in were they carried on, under a round
  or a worn corner (Design X's virtual sharp edge); where two surfaces or a surface and a plane
  meet; a sketch dropped onto a surface; a tube's traced centreline; a
  curve offset along the surface. Taken as a sweep's path, a loft's guide
  (X17), the line a face is split along (X21), a surface's edge (X24), a
  pattern's path (X20). In the view: points dragged along the scan, the
  curve's distance from the scan shown as on a sketch. *Done when:* a
  handle's centreline drawn in six clicks sweeps a profile that fits its
  scan as well as the traced route does.

### Phase 3 · Solids

- **X16 · app · L · P1 · Wizards: from regions to a sketch and a feature:
  built 24 December, the five boxes and one that runs them over every region;
  the built-in route itself stays as it was.**
  Five boxes on the Solid tab, each a chain of engine tools the app already
  calls one by one, previewed against the scan before anything is kept, and
  leaving ordinary features (a plane, a sketch, a feature) in the history to
  edit:
  - **Extrude from regions.** Pick the wall regions (or one "pulled"
    region), or the flat top. It finds the direction (X10), cuts square to
    it where the profile is cleanest, fits the sketch, reads both ends off
    the scan (`toScan`, or the flat regions that cap it), reads the draft
    (`scan_draft`), and shows add or cut by which side the scan is on.
  - **Revolve from regions.** Pick turned regions: the axis, a half cut
    through it at the angle clear of holes, the fitted profile closed on
    the axis.
  - **Pipe.** A click on a tube: the centreline traced
    (`reverse_scan_tube_trace`), its diameter and bend radii read, swept;
    a wall if the inside was scanned.
  - **Loft through stations.** A path (a curve, an axis, a centreline) and
    a count: planes along it, each cut fitted like the first (`sections`,
    `fit.like`), lofted.
  - **Primitive.** A region whose kind is a cylinder, cone, ball, ring or
    box: the solid itself, sized and placed.

  The main window's Faces tool has the smallest of these already, each
  carried through on 23 December: a scan face clicked offers a cut there, a
  hole, a boss, or a sketch (`server/public/tools/regions.js`,
  `server/src/facefeature.js`). The built-in route becomes the same wizards
  run over every region, so a
  part it gets wrong is corrected region by region rather than started
  again. *Done when:* the bench plate, bracket, shaft and flange are each
  modelled from an empty tree by wizards alone to the fit the AI model
  reaches, the plate in under five minutes by the clock.
- **X17 · engine · L · P2 · Sweep and loft to parity: built 25 December.** Sweep: one or two
  **guide curves** the profile is scaled to; the profile kept square to the
  path or to a fixed direction; a **twist** in degrees; several profiles
  along one path. Loft: **guide curves**; at each end **tangent to** the
  face it starts on or **square to** its sketch, with a weight; **closed**
  (the last section joined to the first); smooth through more than two
  sections without folding (`loftFold.ts` reports folds today). *Done when:*
  a made-up duct (a rectangle to a circle on a bent path) and the wing of
  the agent rounds are each one feature, within tolerance of their meshes,
  and export clean.
- **X18 · engine · L · P2 · Rounds beyond an edge at one radius.** A round
  between two **sets of faces** (which crosses the small edges that stop an
  edge round); a **full round** over a thin wall's top; **corners** where
  three rounds meet set back and blended, not left to the kernel; a round
  that keeps **curvature** across its seams (a conic or G2 section) for
  styled parts; and for every round that fails, the largest radius that
  would build, said in the box (the engine says it for some). Open CASCADE
  gives less here than Parasolid: this item is held to what can be made to
  work, and X2's list says how much it matters. *Done when:* on a made-up ribbed cover the rib tops carry full rounds and
  the base a round across its split walls, or the box says in plain words
  why not and what would. *The first two built 25 December; the kernel has no
  corners set back and no round that keeps curvature.*
- **X19 · both · M · P3 · Holes by their standard, ribs, thin walls.**
  Past parity: neither program has a hole feature by its pages. Kept
  because the report already knows which screw a hole is for. A
  hole as one feature with a form: plain, **counterbored**, **countersunk**,
  **tapped** (the thread with it), its sizes from the tables the report
  already matches against, placed on a point, a region or a pattern, and
  read off the scan as a whole (the countersink's angle and diameter are
  read today, the counterbore by its two cylinders). A **rib**: an open line
  in a sketch, a thickness, pulled to the next faces either way, with
  draft. A **thin extrude**: an open profile given a wall. *Done when:* the
  chamfered block's counterbored holes are one feature each (or one and a
  pattern), named in the tree by the screw they take. *Built 24 December; a
  rib drawn from the side and a wall that follows its line, 25 December.*
- **X20 · both · M · P2 · Patterns of features, along a curve, with gaps,
  from the scan's own count.** A pattern takes **features** (a pocket with
  its round and its hole) as well as a body, in a row, a grid, round an
  axis, or **along a curve** (X15); single copies can be **left out** by a
  click on their preview. And one button from reading to feature: "Repeats
  round an axis" (`scan_pattern`) answers a count and a pitch; **Make the
  pattern** takes the feature picked and repeats it so, each copy's fit to
  the scan shown, a copy that does not match the scan (a missing tooth, a
  blocked hole) marked. *Done when:* the flange's bolt circle is one hole,
  one click on "Make the pattern", and a part with one of six holes plugged
  shows that copy in red.
- **X21 · engine · M · P2 · Faces replaced, split and carried on:** *built
  24 and 25 December.*
  **Replace a face**: a face of the body swapped for a surface fitted to
  the scan there, the neighbours carried on or cut back to meet it (the
  main window's "Cut the part to this surface" does a special case by a
  split; this is the general one). **Split a face** along a sketch or a
  curve, so one half can be drafted, moved or coloured. **Extend** a
  sheet's edge by a distance, straight or following its curvature:
  *built 24 December* (the engine's feature `extend`, pinned at `365280f`;
  Studio's *Surface › Extend*, its open edges picked in the view). A surface
  that would fold over itself is refused with the most that goes. Studio's
  view draws the open edges of every body that is not closed, in red
  (`studio/rims.js`), but not the surface itself: the engine's STEP and STL
  leave surfaces out, and no other command was found that gives their triangles. (Since
  25 December they are drawn: X24 in the table at the end.) A curve that is no line or circle is drawn as the
  arc through its ends and middle, and a closed one of those not at all. (For the engine:
  `reverse_body_describe` refuses `where: { open: true }`, as it first asks its
  faces, so the view reads every edge of the surface instead; and `open: true`
  takes a round sheet's seam for an open edge, so that an Extend of a whole tube
  by that query is refused. The view leaves the seam out.) **Replace a
  face** and **Split a face** *built 24 December* (the engine's `replaceFace`
  and `splitFace`, pinned at `7d8cde7`), on *Modify* and beside a face picked in
  the view: the face with its rounds, which are healed over first, becomes the
  surface made last or another; a split goes along a sketch, a surface or a
  plane. The preview says how far the new face lies off the old one, or how
  many faces there are now. *Tried* in the window on the housing: a block 12 mm
  high with a flat roof, the roof clicked, replaced by the dome fitted to the
  scan (0.016 mm rms): one feature, the roof within 0.05 mm of 87 % of the scan
  under it, and with the wall at 8, 10, 13.5 and 16 mm it stands at the same
  dome, a valid solid of 6 faces; its STEP read back closed. A block's side
  split at 5 mm, its upper half leaned 3° alone, volume as reckoned. (The kernel
  leans no half whose neighbour in the same plane stays, cut upright.)
  **Untrim** a face back to its whole surface: *built 25 December* (the
  engine's `untrim`), *Untrim a face* on *Surface* and beside a face picked in
  the view. The answer says how large the surface is beside the face, how many
  holes closed and how far it goes on. An edge of a hole picked closes that one
  alone, an outer edge carries the surface on past that side alone. *Tried* on
  the m12-charger: its top whole (3778 to 8760 mm², five holes closed), with one hole
  closed, past one side by 4 mm, a cylinder, a ring and a fitted surface, each
  in 0.1 to 0.3 s; the body split by the whole top; two faces are refused.
  **Refit a brought-in body**: *built 25 December* (the engine's `refitBody`),
  *Move onto the scan* on *Solid*, beside *Import a STEP*, and a double-click on
  its row in the History (`studio/refitbody.js`, `studio/refitform.js`). The
  faces are held tight to the scan, loosely or left, all alike or some of them
  clicked otherwise; one press moves them, with the seconds counted and a Stop.
  The engine names only the faces it judges of another shape than the scan, two
  where thirteen stand off, so the app holds places all over every face against
  the scan again itself: each face wears the colour of what became of it and has
  a row, those off the scan first, with how far it went, how much of it is off
  and by how much, why one stayed, and which others it is still square or in line
  with. A click on a row turns the view to the face, one on a face opens its row.
  *Tried* in the window on a real scan, the m12-charger, with both its STEPs.
  The engineer's (98 faces): 64 of 74 moved, by 0.18 mm at most; the 10 that
  stay are two bent pins, and say so; none stands off; 98.2 % of the scan
  within 0.1 mm before, 98.9 % after. A plain one (54 faces): all 50 moved, by
  0.20 mm at most, and 13 still stand 0.4 to 2.3 mm off, each named, for the
  model lacks what the scan has there. A side of the made-up plate, 0.3 mm too far
  out, came back to 0.001 mm. The engine takes 11 to 20 s for these, and the
  window adds nothing to it: 35 to 131 s were measured there before, for the
  ring that turns while the engine works had the whole window drawn at every
  frame, which without a graphics card took some seven of the processor's
  cores. A Stop or a Cancel on the m12-charger is over within 1 to 3 s, the
  part as it was; the box says at once what it does. On nine more bodies,
  the bench's STEPs against their scans among them, the plate, shaft, link,
  housing (88 s) and bracket go tight and loosely alike, as the engineer's
  m12-charger does; the bolt's STEP does not lie on its scan, and the box
  says so. *Not every body goes:* the flange and the block are refused
  either way at slivers under 0.1 mm² that the STEP has, the fulcrum's at a
  corner, and the plain m12-charger held loosely, as its faces do not close
  where they then stand. The face a refusal names, left alone, breaks as
  before, so the box offers it with the faces it meets, and at a sliver all
  slivers with theirs: with that one press the flange and the block went.
  The plain m12-charger held loosely never did, and the box then says that
  this body cannot be moved like this. A hole or a chamfer after a refit,
  and a parameter changed above it, build on it again; so does the refit
  where the scan is aligned again. A ring-shaped or freeform face is never
  moved by the engine, nor what runs on smoothly from it. Kept, opened again
  and opened from the History it has its rows again; the CAD scripts bring
  the body in after it.
  *Done when:* the housing's
  flat roof is replaced by its fitted dome in one feature that survives a
  change of the wall's height.
- **X22 · both · S · P3 · A shell at the scan's own wall: built 24 and
  25 December.** Shell and
  thicken take `thickness: "fit"`: the wall read off the scan where both
  skins were scanned (`thickness_measure`), with its spread, and the round
  value offered. Faces given their own thickness. *Done when:* the housing
  shells to the round value of its own wall, read with its spread, without
  a number typed.

### Phase 4 · Surfaces

- **X23 · both · M · P1 · One fitted surface, with its controls.** The
  `surface` feature takes a region (X6) or the selection (X3). In the view:
  its net drawn on it, the count each way on two sliders with the fit's
  miss redrawn live (it fits in 10 to 20 ms); an arrow to **turn its flow**
  so the net's lines run along the shape, not across it; how far it reaches
  past the region (`expandPct`), dragged. Each edge can be **held** to a
  neighbouring face, in contact or tangent (the patch network has `side`
  for this; the single surface has not). *Done when:* the domed cover's
  roof is fitted from its region in three clicks, tangent to the wall's
  round along one edge to within 0.5°. *Done 25 December*, on a made scan: the
  table at the end.
- **X24 · both · L · P1 · Surfaces trimmed, carried on, filled and sewn by
  hand: built 24 December.** A **Trim** box in which surfaces and bodies cut each other and
  the pieces are shown apart, each clicked to keep or drop, with the result
  previewed and the open edges that remain drawn in red (the engine's
  `trim` decides by itself today and answers "not closed, N open edges").
  **Extend** (X21) is built, and this item no longer waits for it.
  **Fill**: a gap bounded by edges closed with a patch, in
  contact or tangent to each neighbour, three to six sides and more by
  splitting (the network's cell fill, offered on a body's open edges).
  **Sew** with a tolerance, saying what it joined and what is still open.
  **Offset** a surface. **Cut a body by a surface** (`split`) with the side
  to keep clicked. *Done when:* a part made on purpose of four planes, a
  cylinder and one fitted surface is closed into a valid solid by hand, in
  the order a QuickSurface tutorial does it, and its STEP reads back
  closed.
  *Its first part built 24 December*, all with what the engine does today
  (`365280f`), three boxes on Studio's *Surface* tab
  (`studio/closeform.js`, `closing.js`):
  **Cut and sew**: the open surfaces, each ticked, with the piece of it that
  stays (on the scan, the largest, the smallest, uncut, or clicked); carried on
  past their edges first by a length to type, each cut by all the others at
  once, then sewn; a solid where no edge stays open, else how many edges are,
  how long, in red in the view. What it does stands on the part and can be done
  again with other choices; OK keeps it as one step of undo.
  **Fill an opening**: an open edge clicked, its round of three to six edges
  closed with a patch, touching the faces there or tangent, and sewn.
  **Cut, keep a side**: a body or a surface cut by another, the side clicked.
  The surface a solid was closed from is put out of sight by the service while
  the solid stands (`src/behind.js`), or the STEP would hold the part twice.
  *Tried* in the window on a made-up part of four planes, a cylinder and a
  domed fitted surface: the six surfaces closed in one press into a valid solid
  of 6 faces, all of the scan within 0.1 mm (rms 0.016 mm), its STEP read back
  closed; with nothing carried on, 15 edges left open and said; the top filled
  as a patch instead, touching: a solid too, its STEP read back closed (tangent
  left two edges open, 60 mm, and said so); the solid cut by a surface, either
  side clicked. The surfaces were fitted by the engine's own calls, not by
  clicks, on a made scan: a real scan and a tutorial followed by hand are left.
  *Its second part built 24 December*, with what the engine has gained
  (`7d8cde7`), in the same boxes (`studio/pieces.js`): **the pieces shown**,
  every one a cut would make drawn before any is kept (a `split` with
  `preview: true`), those that stay in colour, the others pale, each clicked in
  the view or by its size in the box; kept by a place on each (`keep: { at }`),
  so several may stay, or none, and the surface then only cuts the others. If the
  others, cut by then, part a surface less than the pieces shown, more of it
  stays and that is said. **Sewn** by `boolean` with `solid: true`, over gaps up
  to a length typed (1 mm at most), and said: how many were joined, the widest
  gap, the edges still open; the surfaces go into the solid, so none has to be
  put out of sight any more but those of an older Trim. **Fill** from the edges
  alone too (`fill`), any number of them, also by itself where the scan shows
  nothing. **Offset the body** takes a surface, and Studio's *Trim* takes the
  surfaces it closes.
  *Tried* in the window on the same made-up part: the 31 pieces of its six
  surfaces shown in 13 to 15 s (most of it carrying the surfaces on), nothing of
  it left among the features; the right ones chosen already; one press to a valid
  solid of 21,854 mm³ and 6 faces, all of the scan within 0.1 mm (rms 0.016 mm),
  its STEP read back closed, one undo. The top left out: 4 edges open, 147.0 mm,
  said and red; filled on the scan (21,859 mm³) and from its edges (21,851 mm³),
  valid, the latter's STEP read back closed. A block of 14,400 mm³ cut by two
  sheets: the two outer of its three pieces kept, 4680 and 3420 mm³. Two sheets
  0.3 mm apart: not sewn as they are, sewn with 0.5 typed, "the widest gap sewn
  over is 0.300 mm". A window cut in a round sheet, filled tangent: within 0.001 mm
  of the round.
  *Tried by another* on 25 December: Cancel or Stop in the middle was not obeyed
  (the cut went on, a surface whose call was stopped carried on by less), and
  pieces worked out for choices changed meanwhile were shown for the new ones.
  Mended (`studio/tries.js`): what was made is taken back at once, and of what is
  asked for meanwhile the last stands.
  *Left:* a real scan and a tutorial followed by hand; a surface itself drawn while
  it is not being cut (built 25 December: the table at the end); tangent over the made part's top, where the walls stand
  steep to the patch and the kernel lays none (refused and said).
- **X25 · engine · L · P1 · An automatic surface that always closes.**
  `reverse_network_auto` lays patches along the scan's creases and leaves
  out what it cannot lay out (the bracket: 72 %). From Studio it covered a
  pebble of 20,336 triangles in 13 s, and ran 231 s on the whole test
  plate, 201 s of it laying out. Its limit counts the laying out too since
  `365280f`: past it the call is refused with nothing changed. **Both modes below are
  built in the engine since 24 December, and Studio's box since 25 December (the table at
  the end).** 15 of 15 real scans closed, valid and back from STEP; 8 of 15 hold 99 %
  within 0.1 mm. *Left:* the bolt, the housing, the charger and the fridge bracket (98.4 to
  98.9 %), the gear (91 %) and the cap (95 %); gear and cap over five minutes; organic
  measured against the scan's noise; seven more organic meshes. As Design X names the modes: **Mechanical**: as now, the creases kept, with the regions it
  cannot lay out today (the two no cut stays inside, the tangle, the cells
  whose maps fold) closed by a fallback. **Organic**: no creases wanted; an
  even four-sided layout over the whole mesh from a field of directions
  (the principal curvatures, smoothed), a target count of patches on a
  slider, every watertight mesh closed, always. Both answer what they do
  now: the share within tolerance, the worst patch, the worst angle. The
  result is one feature; X27 edits it. *Done when:* the eight bench scans,
  the cap, the Artec gear and ten organic meshes from public sets each
  come out a closed, valid solid that reads back from STEP, 99 % within
  0.1 mm (organic: within three times the scan's noise), none in over five
  minutes.
- **X26 · app · L · P1 · Patch networks drawn in Studio's view.** The
  engine's drawing (corners clicked on the scan, an edge dragged out into
  the next patch, a point put into an edge and dragged, C for a crease, the
  wheel for a strip's spans, a click to fill, creases suggested and
  accepted) works in the engine's own window. In Studio "Patch network by
  curves" is a form (since 23 December it asks for a point in each region
  to fill, and Edit a patch network lists the networks with their points to
  choose from). The same interaction in Studio's view, by
  `reverse_network_create` and `reverse_network_edit`: the scan coloured by
  curvature while the box is open, the patches shown as fitted within a
  quarter of a second, a row per patch with its miss, the line of status
  (patches, worst angle, worst gap), a body's edge picked as a boundary
  with contact or tangent. *Done when:* the scooter cover's 2 × 3 network
  of agent round 12 is drawn in Studio by clicks to the same figures.
- **X27 · engine · L · P2 · on hold till X44 (decision 2) · A free-form cage's
  controls on a patch network.** What QuickSurface's Free Form has beyond drawing: a **loop**
  put across a strip in one click (every patch of the strip split, the
  network staying four-sided); an edge **pulled out** into a new row along
  its whole strip; **symmetry**, one half drawn and the other kept its
  mirror across a plane, tangent across it; a patch or a corner **let go of
  the scan** and placed by hand, for the part of a shape that is broken,
  worn or was never scanned, the rest still fitted; corners where three or
  five patches meet held smooth exactly (they are held near tangent today,
  and the angle reported); a wall given to an open network in the same box
  (`thicken`, refused both ways for several patches today). *Done when:* the
  cap is modelled as one symmetric network with its worn rim let go and
  drawn true, 99 % of the rest within 0.1 mm, zebra stripes (X30) unbroken
  across every patch edge that is no crease.
- **X28 · both · M · P2 · Free and prismatic in one part, joined well.**
  `ROADMAP.md` A6 joins freeform pieces to a base of profiles where they
  stand on a flat face. Left open there: the piece closed where it is cut
  and with a hole through it; a part moulded all over. With X23 and X24 a
  fitted surface replaces or cuts any face of a prismatic body, and with
  X26 a network's edge runs along a body's edge tangent to its face: the
  wizard for it is "this region is free: fit it and join it", from the
  region's buttons (X6). *Done when:* the fridge bracket is profiles where
  it is flat and surfaces where it is moulded, 95 % within tolerance, and
  its wall thickness still a number to change.

### Phase 5 · Checking

- **X29 · app · M · P1 · The accuracy dock: built 24 December.** A panel that stays open down
  the right of Studio (and can be closed): what is compared (the bodies,
  the open sketch, the tool's preview, one feature, one region); the
  tolerance and the range, typed or dragged on the colour bar; a histogram
  with the share inside tolerance; the worst places as a list to click
  (`STUDIO.md` W45's list, which Studio's Review already shows and turns
  the view to); "Only what I am working on". It is
  **live in every tool's preview**: an extrude's depth dragged (W62)
  recolours the scan under the preview before OK, as QuickSurface does,
  using the app's own measure (`server/src/livemeasure.js`, which agrees
  with the engine to 0.2 %) so that it keeps up. W62 found that the
  engine's own preview takes one to several seconds, so its handle shows a
  light ghost and the engine builds when the drag rests: the dock colours
  by the ghost while it moves and by the built preview at rest. *Done
  when:* dragging a round's
  radius from 1 to 4 mm recolours the scan beside it at ten frames a
  second, and the figure shown at rest equals `reverse_body_compare`'s.
- **X30 · both · M · P2 · The body's own shape, analysed: built 24
  December, in the app alone.** Looks for the
  part in the view, chosen in the dock: **curvature** (colour); **zebra**
  stripes and a mapped room, to see a kink in a highlight; **continuity**
  along each edge between two faces, in contact, tangent or curvature, as
  a colour on the edge with the angle and the jump (the engine reads it for
  a network; here for any two faces); **draft** against a pull direction
  with undercuts in red (`scan_draft` reads the scan; this reads the body);
  **wall thickness** of the body with thin places marked (the fin check,
  `server/src/fins.js`, is one case). Zebra, curvature and draft are
  shaders on the page; continuity and thickness are the engine's. *Done
  when:* on a made-up body with one tangent and one merely touching edge
  the two read as such, and a made-up cover with one undercut rib shows it
  red at its pull direction.
- **X31 · app · M · P2 · Measured between anything, and kept: built 24 December.** Measure in
  Studio takes any two picked things (a point on the scan, a fitted
  element, a face, an edge, a corner, an axis) and gives the distance, the
  angle, the radius, with the scan's value and the body's side by side
  where both exist. A reading can be **pinned**: a tag in the view with a
  leader, listed under Objects, updated when the part changes, printed in
  the inspection PDF. *Done when:* a pinned reading, a bore to an edge with the scan's value
  beside the body's, follows a change of the plate's length and is in the
  PDF. Seen on the bench plate: its bore's rim to its end edge, 40.000 mm on
  the part and 40.000 ± 0.002 on the scan; the plate 5 mm longer that way,
  45.000 beside the scan's 40.000, said as read before the face was moved off
  the scan; both in the PDF. The scan's value is of the same faces fitted to its
  points, with its ± by the rule of a dimension's (Y94); a place of the scan
  clicked is one point and has none. Not there: a face, an edge or a corner
  is picked on the part, so on a scan without one it is fitted elements and
  points that are measured.

Already listed: **`ROADMAP.md` B7** (inspection by datums and limits) and
**D8** (a drawing of the part).

### Phase 6 · History and parameters

- **X32 · app · M · P2 · History to parity.** Features **dragged** to a new
  place (Move up and down exist), refused with the reason where the engine
  refuses; **groups** to fold (the engine has folders for bodies); a
  feature's **parents and children** lit on hover and listed (the rows
  carry `uses`); **Hold the rebuild**, so five edits build once (the
  engine's batch `build: "end"`); **copy** a feature with its sketch to
  another place or plane; a failed feature's box opening on the field that
  failed (a refusal is said at its field where that is known, and a failed
  box keeps its form, since 23 December). *Done when:* a pocket's sketch, cut and round are copied to a
  second face in one action and edited apart.
- **X33 · app · S · P3 · Variants from a table.** The parameters as a table
  with a column per variant ("M6", "M8", "M10"), one built at a time, each
  exported with its name. Neither program has it; SOLIDWORKS users expect
  it. *Done when:* the flange in three bolt sizes is three STEPs from one
  part. *Built 24 December.*

Listed in `STUDIO.md` and built on 23 December: **W48** (suppress and roll
back from the main window), **W50** (undo for each thing done by hand),
**W54** (edits kept).

### Phase 7 · The mesh, inside the modelling window

- **X34 · app · M · P2 · A Mesh tab in Studio.** `STUDIO.md`'s decision 5
  keeps the tools that change the scan off the ribbon, since the part is
  measured against the scan. Both programs have them a tab away. A **Mesh**
  tab with the engine's mesh tools (fill holes, smooth, the smooth brush,
  reduce, cut, delete the selection, remove islands, flip, and X35's), on
  one rule that keeps the reason for decision 5: the scan **as opened** is
  kept, the edited mesh is what tools read, and the dock (X29) says which
  of the two the part is being measured against, with a switch. A mesh edit
  is a step of the session's undo like any other. *Done when:* a notch in a
  section, traced to a dent in the scan, is brushed smooth and the sketch
  refitted without leaving Studio, and the inspection PDF still measures
  against the scan as opened and says so.
- **X35 · engine · M · P2 · The mesh tools the two have and this has not.**
  **Defeature**: a selection replaced by the surface carried across from
  round it (delete and tangent fill, in one step, previewed), for a boss,
  lettering or a marker dot's scar. **Remesh** to even triangles of a given
  size, edges kept. **Sharpen**: the scan's rounded-over edges made sharp
  where two flat or evenly curved regions meet, by carrying both on to
  their meeting line (regions give the two sides; Design X's Enhance
  Shape). **Boundaries**: an open rim smoothed, carried on by a distance,
  or fitted to a circle or a straight line. **Split**: the mesh cut along
  a curve drawn on it (X15) or by a surface, each side a mesh of its own. *Done when:* each has its test
  on a made-up mesh with the true shape known, and the sharpened bench
  block's edges lie within the scan's noise of its true edges.

Already listed: **`SCANRULER-0.15.md` SR14** (the engine's mesh tools on the
cleanup page), **`CLEANUP.md` phase 8**.

### Phase 8 · Out to CAD

- **X36 · app · L · P1 · SOLIDWORKS: the macro proven, then a live
  add-in (on hold, decision 1).** `<part>_solidworks.bas` has never been run in SOLIDWORKS. First
  that: the eight bench parts built by their macros in SOLIDWORKS, each
  compared with its STEP by volume and by a body compare, every refused
  step mended, as the Fusion script was (which found eight bugs no stand-in
  could). Then what LiveTransfer and QSConnect are, with LiveTransfer's manners (a
  step that will not build is stopped at, made by hand, and gone on from):
  an add-in
  (as `server/integrations/fusion/` is for Fusion) that lists the app's
  parts, builds one into the open document as native features, and builds
  it again where it stands when it changes in the app. *Done when:* of the
  eight parts those whose plans name no missing step come out to 0.01 % of
  their STEP's volume, with a feature tree a SOLIDWORKS user would not
  redraw. **Needs SOLIDWORKS on this computer, and you to run it.**
- **X37 · app · M · P1 · Sketches go over with their relations and their
  sizes.** The scripts draw a sketch's pieces where they lie; in the CAD
  program the sketch is then under-defined blue lines, and a parameter
  drives extrudes, rounds and chamfers only. Each of the engine's relations
  and dimensions has its twin in Fusion, SOLIDWORKS and FreeCAD: the script
  adds them after the pieces, a dimension as a driving dimension tied to
  the parameter of the same name, sketch planes tied to the faces or planes
  they were made on. What a program refuses is named and the piece left
  fixed where it is. *Done when:* the plate in Fusion and in FreeCAD has
  fully defined sketches, and the block made higher there takes its
  counterbores up with it (it keeps them where they were today).
- **X38 · app · M · P2 · What a script cannot build goes over as its
  body: built 24 December for FreeCAD and Fusion; Fusion not run.** A plan with a thread, a fitted surface, a patch network or a gear
  stops short today and names what is missing. Instead: the features up to
  it are built natively, the body as it stands after the step that cannot
  be built is brought in from a STEP at that point of the tree, and the
  features after it are built on that, as both programs do with their
  fitted surfaces. *Done when:* all eight bench parts and the cap arrive
  whole in Fusion and FreeCAD, each tree saying which steps are native.
- **X39 · app · S · P2 · What is written, chosen: built 24 December, its
  coordinate system on the 25th (X8).** Under More files and in
  Studio: which bodies; solids, or the surfaces alone; in which coordinate
  system (X8); STEP AP214 or AP242, with names and colours; the units. And
  said plainly beside it: IGES is on hold (`ROADMAP.md` D3), Parasolid is
  not written.

### Phase 9 · The window's controls

Listed in `STUDIO.md`, counted on here, and built on 23 December: **W62**
(a handle in the view for an extrude's distance, a revolve's angle and a
round's radius; W78 has the rest), **W63** (keys for the commonest tools,
the last tool again), **W49** (a right-click menu), **W51** (a flat view),
**W43** (the cut capped and dragged), **W47** (a scale bar).

- **X40 · app · M · P1 · What a click takes: a filter, a window, what lies
  behind: built 24 December.** A small bar in Studio's view: Scan · Regions · Elements ·
  Sketches · Faces · Edges · Corners · Bodies, each a toggle with a key;
  with no tool open a click takes the nearest thing allowed, and a tool
  sets the bar itself to what its field needs. **Shift + drag** draws a
  window (to the right what lies inside, to the left what it touches, as
  the engine's own window and CAD do). A second click in the same place, or
  a held click, lists **what lies under the pointer** to choose from (the
  face behind, the region under the body). Ctrl adds, as on the cleanup
  page. An edge picked can be widened to its **tangent chain** or its
  **loop**, a face to **every face of its feature**. *Done when:* twelve
  edges of the bracket are picked for one round by one loop pick and one
  window, and a region under a body is picked without hiding the body.
- **X41 · app · M · P2 · What is shown, per object: built 24 December.** In Objects, each row:
  an eye, a colour, a see-through slider, and for the scan its look:
  shaded smooth, shaded flat, points, wire, by region, by curvature, by
  deviation. Bodies: shaded, with edges, edges alone, see-through.
  **Alone** (hide all else) and back. **Two views** side by side that turn
  as one, the scan in one and the part in the other, or two looks of the
  part (the main window has this for two versions or two runs, W57; Studio
  has not). **Views kept by name** with the part. *Done when:* the cap is
  worked with the scan by curvature at left and the network over a faint
  scan at right, and the layout is there when the part is opened again. Seen
  on the cap: its scan by curvature at left, one patch of a network over the
  scan at 80 % see-through at right, turned from the right, and all of it
  back when the part was opened again. Studio draws an open surface by its
  rim alone, so that patch is its outline there; a closed body is drawn whole.
  The looks and *This alone* are in each row's menu, beside its tick; views
  kept by a name stand under *Views*. Not there: the handles of a tool stand
  in the left view only. X31's readings and these looks were seen in the dark
  theme too.
- **X42 · app · S · P2 · The mouse and keys you already know.** Settings ›
  3D view has this app's, Fusion's, SOLIDWORKS' and FreeCAD's mouse, and
  Studio has keys for five tools and Enter for the last one again (W63),
  none of them yours to change. Added:
  **Design X's** (from its guide and its Mouse Help overlay) and
  **QuickSurface's** (published nowhere in writing: set from what you tell
  or show), since they are the two your hands know. And a
  table in Settings where any tool is given a key, kept with the settings,
  shown in the tooltips and in Help › Keyboard. *Done when:* you turn, pan
  and zoom a part in Studio without thinking about it on the first try.
- **X43 · app · S · P3 · Panels moved, and a second screen: built 24 December.** Studio's left
  column, the tool's box and the dock (X29) dragged to either side or off
  into a window of their own (a second screen holds the tree and the dock),
  the arrangement kept (`STUDIO.md` W55 keeps the windows' own places).
  Built (`studio/arrange.js`): a panel is dragged by its head, the places it
  can take shown over the window, or sent by the small menu in its head;
  several on one side stand under one another; *Usual arrangement* at the
  window's foot, and in the other window's, puts all back in one press. The
  window of their own (`studio-panels.html`) holds the very same panels, run
  by Studio's own scripts on its one session, so nothing has to follow
  anything: menus, questions, Ctrl+K, F1, undo and the rest answer in the
  window they were asked in, while the other waits. Closed, its panels go
  home; Studio closed or loaded afresh, it goes or is taken up again. In the
  desktop app its place is kept beside the windows' of W55, and one whose
  screen is gone comes on a screen there is. Seen in a browser in both themes
  and at 1000 px, and in the desktop app from the sources. Not tried: a
  monitor really unplugged, screens scaled differently, an installed build, a
  screen reader. Left: a tool opened from the other window leaves the
  keyboard there until Studio's window is clicked; a browser (not the
  desktop app) opens the window on its own screen only, to be moved from
  there, and may hold it back until *Open it* is pressed.

### Phase 10 · Proof

- **X44 · you and the app · L · P1 · The replacement test.** Seven of your
  own scans, one of each kind of work: a machined plate or bracket; a
  turned part; a casting with draft; a moulded shell (the cap); a bent
  sheet part; a gear or a threaded part; one organic shape. Each is taken
  from scan to a part open in your CAD, **by hand in Studio, no AI model**,
  and then once more the app's own way. For each: the time by the clock,
  the share within tolerance, the count of features, and a list, kept as
  you go, of every moment you reached for something and it was not there or
  did not work (X2 keeps the refusals by itself). Run once now as the
  baseline, and again after each phase; W60 is built and one part has
  been modelled by hand to its end (the fulcrum's scan, 77.1 %), so the
  baseline can be whole parts.
  Where you still hold a licence, the same part in QuickSurface or Design X
  with the same clock is the comparison. What the list turns up becomes
  items here. *Done when:* all seven are finished by hand in this app in no
  more than one and a half times what the other program takes you, each at
  or above its fit there, and you have done a month of real jobs without
  opening either.
- **X45 · app · S · P2 · "Where is it here?"** A page under Help, and the
  command search (Ctrl+K) taught the same words: the names of Design X's
  and QuickSurface's commands, each answered with this app's tool and
  where it is. "Auto Segment" finds Segment; "Mesh Fit" finds Fit a
  surface; "Accuracy Analyzer" opens the dock; "LiveTransfer" opens the
  scripts. A command with no match here says so, with the item of this plan
  that will add it. *Done when:* every command named in this document
  finds its answer.

## What this app has that the two lack, or have less of

Kept, and not traded for parity; some are the reason to move.

- **The part made by itself with no AI at all** (the built-in route), or by
  an AI model of your choice, one on this computer included: free-form
  pieces too, an honest verdict, and changed in words afterwards ("make the
  two holes Ø8"), in Studio too, where each thing the model did is a step
  of the history to undo (W61; tried with a made-up model only). QUICKSURFACE AI (2027) builds prismatic parts through an
  outside assistant; Design X's assistant answers questions.
- **Your own agent in the modeller's seat** over MCP, as QuickSurface now
  has too; here it also cleans the scan, and gets every tool this plan
  adds: what you can click, it can call.
- **What the scanner missed, inferred and marked so**: bores too deep,
  undersides, broken parts rebuilt from their mirror, a replacement piece
  cut at the break; every face of the part measured, partial or inferred.
- **Numbers read with how sure they are**: a round, a draft, a chamfer, a
  thread, a gear's module and teeth, a hole against the standard sizes, a
  relation "1.3 sigmas from parallel".
- **The inspection PDF**, the scan check's warnings (a doubled skin,
  tracking drift, a warp), the scale from one caliper reading, the scanner's
  calibration.
- **Cleanup as a scanner program does it**, with marker dots and blocks
  found, scans aligned and merged, presets, and batches.
- **Sheet metal's flat pattern as a DXF, gears, threads, printing** (3MF,
  slicers, printers).
- **Named parameters with expressions**, versions of every part, a command
  line for a night's batch.
- **Local, yours, no seat to pay for.**

## What is not matched, and why

| What | Why | What instead |
|---|---|---|
| The Parasolid kernel | Both programs license it. This app's kernel is Open CASCADE, run inside the engine's browser. Rounds across awkward edges, shells and offsets of tight shapes, and booleans of touching faces fail more often and take longer; a build step has a five-minute limit. | X2 counts what fails on your parts; X18, X21 and X24 mend what matters most; the engine already retries booleans, guards volumes and names the cause. A part that will not round here still goes to your CAD with its history (X36 to X38), where its kernel rounds it. |
| IGES | On hold by your decision of 17 November (`ROADMAP.md` D3): the kernel library the engine uses writes STEP and STL only. | STEP, which everything that reads IGES reads. Say so if a customer of yours still asks for IGES. |
| Parasolid files (x_t) | No open writer. | STEP. |
| The history rebuilt inside NX, Creo and Inventor (LiveTransfer; QSConnect for Inventor) | Each needs that program here to prove it (X36's lesson: nothing unrun counts). | STEP into them; Onshape and Inventor wait on `ROADMAP.md` decision 2. Named in [Decisions](#decisions-for-you). |
| Other CAD programs' own files read in (CATIA, NX, Creo, SOLIDWORKS, Inventor: Design X Pro) | Each is its maker's format, read by licensed libraries. | STEP from that program; a STEP is brought in as bodies or as the reference (X9). |
| Scanning straight into the program, probing arms | `CAPTURE.md`, set aside since 6 December for any maker's captures. | The inbox folder a scanner program exports into. |
| Design X's point-cloud scale (hundreds of millions of points from long-range scanners) | Not your work as the plans describe it. | E57, LAS and PTX are read; X1 sets and says the limit. |
| Texture and colour on the mesh | Its own plan (`engine/docs/texture-plan.md`). | — |
| Their exact names and looks | Only the way of working is taken, never code, pictures or wording. | X45 answers their names. |

## The order

What is left of it, as `FEATURES.md` has it (its batches 4, 9, 12 and 13):
step 1 waits for you but for X2, which is built; steps 2 and 3 are built;
of step 4 X23, X24 and X25 are built (what is left stands in the table), X26 but
for a body's edge as a boundary; of step 5 X36; then 6 to 8. Two changes: X21's Extend came
before X24, which needs it (built 24 December), and X30 before X27, whose
proof uses its zebra. X24's three boxes are built since, with what the engine
gained for them.
X44 orders the P2s alone, so the P1s do not wait for it.

1. **First:** X44 run once as the baseline (yours: your parts, your hand,
   your clock), and X2 switched on. The
   by-hand route they need (W60 Studio on a scan, W41 every tool works,
   W68) was built on 23 December.
2. **Reading the scan (P1):** X3 selecting, X4 to X6 regions, X7 alignment,
   X10 and X11 datums, X40 picking. After these, a prismatic part can be
   set up by hand as in either program.
3. **Sketch and solid (P1):** X12 the cut dragged in the view, X13 the
   editor's tools, X16 the wizards, X29 the dock (W67 the scan under the
   sketch and W62 handles, counted here, are built). After these, QuickSurface Pro's prismatic work is covered;
   run X44 again.
4. **Surfaces (P1):** X23, X26, X24, X25. After these, its free-form work
   and Design X's surfacing are covered for most parts.
5. **Out (P1):** X36 SOLIDWORKS, X37 relations carried.
6. **X1** beside all of it, measured at the start, mended as the figures
   say.
7. **The P2s by what X44 turned up**, likely: X27, X28, X15, X17, X20,
   X30, X34 and X35, X38, X8, X9, X14, X21, X31, X32, X41, X42, X45, X18,
   X39.
8. **P3:** X19, X22, X33, X43.

In sizes: 13 items are L, 25 are M, 7 are S; 21 are P1. Twenty need the
engine (eight are the engine's alone, twelve are both; a Banana Scan pull
request each, which you merge), and the engine's own are the long ones: X25,
X27, X17, X18, X15. Built as `STUDIO.md` was,
by subagents in rounds with each round looked at in the running app, the P1s
are a matter of weeks, not days; the whole list of months. X44 decides how
much of the P2 list you need at all.

## Decisions for you

1. **Which CAD is the target of the live link**: SOLIDWORKS (X36, as
   `ROADMAP.md` decision 2 says), or is Fusion, which is done, enough for
   your own work? X36 needs SOLIDWORKS installed here and you to run it.
   **Decided 25 December: the macro there is, tested in SOLIDWORKS first**, by
   you; the live add-in is on hold.
2. **Do you use QuickSurface's Free Form enough to want its cage** (X27, L,
   engine)? The patch-by-patch drawing (X26) and the automatic surface
   (X25) cover most of it. Proposed: build X26 and X25, decide X27 after
   X44. **Decided 25 December: wait**, and decide after X44.
3. **Mesh tools on Studio's ribbon** (X34) changes `STUDIO.md`'s decision
   5. **Decided 25 December: yes**, with the scan as opened always kept and
   named, as proposed.
4. **Regions kept with the part and read by the automatic routes** (X4): a
   region you correct changes what the next run builds. **Decided 24 December:
   yes**, and X4 is built with batch 4 (`FEATURES.md`, "The order now").
5. **IGES stays on hold**, Parasolid files are not written, the
   history is not rebuilt inside NX, Creo or Inventor. Say if a customer needs
   one.
6. **The seven parts of X44**: which scans. Proposed: the fulcrum or the
   fridge bracket, a turned part of yours, the housing, the cap, a sheet
   part, the Artec gear, and one organic scan you choose.
7. **Design X's and QuickSurface's mouse schemes** (X42): wanted, or are
   your hands on Fusion's by now?

## Where it stands

| Item | State |
|---|---|
| X2 | built 24 December: tests on the file, the counts and the CSV. The list by X44's seven parts waits for X44, which is the user's. |
| X8 | built 25 December, on `7d8cde7`. Every alignment of a part with something modelled takes it along (`carry: true`: the box, *Zero, Z and X by hand*, *On reference points*, *Lay on the reference* where the scan moves), one step of undo; a plane or an axis of the coordinates it was made in keeps its place, and the CAD scripts, the handles, a copied feature and an opened pattern read it there. *Coordinate system* on the Reference tab (`align_system_add`), its row under Reference with "Write a STEP in it" and Delete, its axes in the view, a sketch's World plane told on it. "Coordinate system" in *Write a STEP* (the engine writes it) and in *Another STEP* (`stepchosen.js` moves every place and direction, read back and its faces and area held to the part's). On the plate, lying askew in its file, modelled and aligned again to a hole's centre and 45° round: 27,386 of 27,386 places within 0.1 mm at an rms of 0.0162 mm before and after, 23,178.9133 mm³ both times, one undo and one redo the same again; by symmetry the same share and rms; Quick seen in the view and taken back with Cancel. Its STEP in the scanner's coordinates has its corners within 0.020 mm of where the scan file has them, in the frame named before the turn it stands as before it (0.0001 mm), valid, the volume the same: saved from both boxes by a press, in millimetres, in inches and as surfaces, before and after an alignment, for a part whose files are in the scan's axes and one whose are not, in a system called `Gehäuse "A"/β 1'` too. What is read back is held to where the move takes it, by the middle of its faces and every corner (its area and faces, held before, are the same wherever it lies). *Lay on the reference* with the part going along: the reference's corners 0.018 mm from the part's, undone and done again. Updated, opened again, a parameter changed, a variant built, aligned once more and discarded: the same shares, rms and volumes each time. The FreeCAD macros of a plate with two patterns of features and of sewn surfaces, each aligned again and then cut once more, run in FreeCAD 1.1.1: volume, box and middle as the STEP's to 0.0001. Not there: a dimension of a sketch to a named system; without carry only the sketches go along, and the app does not offer it. Not run: the Fusion and SOLIDWORKS scripts of such a part |
| X12 | built 24 December (`studio/sketch-cut.js`, `cutmaths.js`, `meshcut.js`; the scan's triangles in a worker, `scan.js`, `src/studioscan.js`). An arrow in the view drags the cut, or an arc its angle about an axis; the cut, a band's outline, or several levels on one sheet; a detail slider and a tolerance; relations taken if ticked (off by default); a flat region as the plane. The bench bracket (122,593 triangles): 0.9 to 1.2 ms a cut; the fridge bracket (288,582): 2.2 ms. A scan of 1.5 million triangles, which Studio holds as 400,000: 2.7 ms a cut. Dragged with the pointer in Chrome drawing on an RTX 5070 Ti, a new place every 14 ms or so: 63 cuts a second shown, the view at 144 pictures a second, the longest wait 28 to 30 ms; so over the 15 asked. No slower card was tried. Drawn without a card, on a machine busy with other work: 7.4 cuts and 17 pictures a second, under it. The first figure given here, 4.7, came of a drag so short that it had few places to cut at. Every new cut had the view build its line's program for the card again, 17 of 22 s of a drag without a card: what is drawn anew at each move now keeps its materials (`shell-stage.js` heldMaterial), as do the lit faces and what a tool shows before it is built. The band's outline is drawn on its button, not while it is dragged. |
| X7 | built 24 December (`studio/align.js`, `alignmaths.js`). The three rows, Quick, By symmetry, Undo the alignment, the triad, the engine's own words on what a zero point leaves open; one step of undo. A line row takes an element, two points, a region's axis or an edge: a straight one of the part, or of the scan where two flat regions meet, by a click on one of them close to the other. On the bench bracket Quick took 0.7 s and a row 0.6 to 1.4 s. By symmetry is found in the window since the same day (`studio/mirrorplane.js`): likely planes by the scan's own axes and flat faces, judged on 700 places and settled on 4000; then set beside Quick's axes. The fridge bracket took 2.0 s, where the engine's own search was still looking after two and a half minutes, the block 1.3 s, the cover 1.6; on nine bench scans the plane lay within 0.03° of the part's own, and within 0.001 mm where that is known (the corner, which mirrors itself only in part, is said to by 68 %). It says the plane, the share of the scan that finds its mirror image and how far off, draws the plane, and refuses in words under a half. A scan of points alone still goes to the engine's search. The plane is taken at once, not shown first. One press of Undo gave the pose before the box, and the same picks sent to `align_datum` gave the same pose to the last digit. On the fridge bracket Quick and Undo the alignment were run; its hole at zero in under a minute is by hand, and not timed. Features already made stay where they are (X8), which the box says. |
| X3 | built 24 December (`studio/regiontools.js`, `regionwork.js`, the cleanup page's own tools shared). Flood, brush, rectangle, lasso, polygon, piece, grow, shrink, invert; the count and area in the foot line; plane, cylinder, cone, sphere and circle fitted to what is selected. On the bracket a flood took 1431 of a face's 1451 mm² and 142 of 148. On the fridge bracket, a moulded part with every edge round, 5° a triangle floods the whole part: there a click on a region is the way, or a smaller angle. |
| X4 | built 24 December, in the app (`studio/segment.js`, `surfit.js`, `meshgraph.js`), with no change to the engine: `scan_segment` answers no such kinds, and a worker in the window keeps the slider live. Area in a region of the right kind at the default setting: plate 99.6 %, bracket 99.8, flange 98.9, shaft 99.4, block 99.5, housing 99.7, link 92.8 (its broken end), bolt 54.6 by the test's own measure, which counts its thread's flanks as wrong though each is found (some 99 % with them): so not the 95 % on all eight. The cover's outer walls are one pull at 1.50°, within 0.01° of the truth, the shaft's steps one axis. A scan of 1.5 million triangles straight from its file is cut in 3 s and again in 2.8; as Studio holds it, 400,000 triangles and some 900 regions, in 5.6 s at first and at each move of the slider (6 to 7 before the fits' slopes were worked out instead of tried out, the regions the same but for one triangle of the 400,000: side by side 7.0 s and 6.0), off the page's thread: over the 2 s asked. **Since the same day** a scan of over 160,000 triangles shows the colours a cut will give, about, from a mesh of 80,000 first, and the exact regions when they are done; a move of the slider gives up the cut under way. On a real mesh of 400,000 triangles with some 650 regions the first colours came 0.3 to 0.4 s after a move and the regions after 4.0 to 4.6; on another, of 85, after 0.4 to 0.5 and 1.7 s. The regions are the same to the triangle as before. While the first colours stand the list still has the old regions. Where the time of the whole goes: some 6,450 patches guessed at, most of them coming to nothing, 3.1 s; 8,500 regions grown, most to be given up, 1.6 s; the rest 0.9 s. Fewer places a guess, or a glance at a few places first, saved 0.1 to 0.7 s and moved regions or lost area on the bench parts, and were left out. What 2 to 3 s would take (reckoned, not tried): the tries shared among some four more workers, each holding the scan and the labels, begun ahead of their turn and taken in turn, one thrown away where a region taken meanwhile touches it, so that the regions stay the same; some 60 MB more memory, and the service, which cuts on one thread, going on as it is. That scan stood in the window 4 s after the page was opened. The bracket takes 0.4 s, the fridge bracket 2. Kept with the part (a draft until "Update the part"; undoing region steps does not survive a reload, the regions do). |
| X4, the routes | built 24 December (`src/handfaces.js`): a run puts the corrected regions in place of those it reads there itself, in `regions.json`, which the moulded and freeform routes, the flat pattern and the AI model's brief read. On the bracket a second run with none corrected gave the same file to the byte, and with one bore said to be free that region was in it. The built-in route's profiles and holes are read off sections and never from regions, so a correction does not change those. Built through to the end on the bench cover (moulded route, some 4 minutes a run; the regions corrected in Studio, kept by "Update the part", the part run again): with nothing corrected the STL was the same to the byte in two runs of the code before and one after; one face of a rib said to be free left that rib short, 96.2 % of the scan within ±0.1 mm against 99.4 %; the four inner walls said to be free left no cover to be read, and the profiles held 74.2 %. Both said so in the log and in the run's warnings: the part's fit is kept with the corrected regions, and a run on them that loses a point of it or more is told (`fellByHand`), and what the cover was read as with and without them is logged (`readOtherwise`). The correction stands either way: no run sets it aside. The freeform and flat routes were not run on a corrected region. |
| X5 | built 24 December. New from the selection, add to, take from, split by the selection, merge, larger, smaller, set its kind, rename, delete, each a step of undo and redo with the engine's. Splitting is by a selection (a rectangle or a lasso drawn across) or, with nothing selected, by a line dragged or clicked across the region (`studio/regionline.js`), which parts what lies behind its front as well; tried on the bench block in Chrome, undone and redone. Mended with it: from 0.7 s after a change of the regions on, when they are kept as a draft, a click on the scan took no region until they changed again. On the bracket: a region made from a rectangle and a brush stroke, undone and redone, kept over a reload. The three clicks for a blend were not tried. |
| X6 | built 24 December (`studio/regionpick.js`, `overregions.js`). A region is taken where a plane, an axis, an element or a direction is asked for, by *Curved patch*, *Fit a surface* and *Wrap* in place of a box, and offers what its kind suggests. The plate was modelled from an empty tree by one region and one button, no number typed: 99.5 % within ±0.1 mm. |
| X10 | built 24 December in the app (`studio/refer.js`). The two finders, a mean plane, the scan's furthest plane and point, a plane from a line drawn across the view, a parallel line; each way a row in *Plane by…*, *Line by…*, *Point by…* that says what it takes (words, not a picture); two or more elements picked with Shift offer what is made of them. The finder read the shaft's axis within 0.005 mm of the part's own from one step's region; the cover's pull direction is told from its walls together or from one wall with those beside it that lean alike, within 0.01° on the bench scan. One flat wall alone is refused, for it can be pulled many ways. **Since 25 December (engine `1aa1b48`) the finders are the engine's own** (`line-turned-axis`, `line-pull-direction`, `plane-view-line`; `studio/found.js`): kept to the scan's points under the regions, or to the elements picked (*One axis of all*, for round ones picked with Shift), so that they go along when the scan is aligned again and are found again when one is refitted. Held against the app's own on six bench scans whose axes are known: over a run of regions both 0.00 to 0.06° off, half of that the scan's own lay; of one region the engine's 0.00 to 0.07° where the app's read 0.00 to 0.21°; from one wall with those beside it 0.00 to 0.02° where the app read 0.04 to 0.18°. Of three walls of the fulcrum that seemed to lean, 0.02° against the app's 18°. On a short arc of one round (60 to 165° of the turn) the engine's finder reads 0.05 to 0.47° off and calls it a guess: there, and for every round, cone and ring picked alone, the line is the axis of that shape fitted by the engine, 0.00 to 0.07°. The app's own reading is kept for one case, a sliver of a round (some 30°) whose fit goes more than 1.5° away from it: on two such faces of the fulcrum the fit is 8.8° and 21.9° off, the finder refuses one, and the app's own is within 0.02°, for it is cut with the faces beside it in view. It is an element of numbers then, and its name says "(a guess)". **A guess is shown as one**: in the line's row, with how far it may be off, why, and the part's axis it may have meant; on every element made of it and every feature on it (*on a guess*), a sketch on such a plane among them, and in the report's list of what was done. Two walls that only face each other are refused now, where the app gave a direction. A line drawn across the view is drawn onto the part's axes by the app before the engine is asked, 1.5° as before. Four of them the engine works out itself since `365280f` (24 December): `plane-mean` of two planes or more, `line-parallel-point`, `point-furthest` and `plane-furthest`, each made from its parents (`refs`) and following them; the furthest place is looked for once, when the direction is chosen, and a direction that moves later turns the plane about it. They are in Studio's *Construct*, and *Plane by…*, *Line by…*, *Point by…* make them of what is clicked (`studio/refermade.js`). Along an axis of the part the engine makes the plane across it too, as the parent; it stands in the list with its tick off. A point clicked for a parallel line is made a point of its own, one undo for both. The line is drawn as long as the one it is parallel to (a bore's axis: short), where the app's went across half the part. Each was made in the window on the plate of `docs/studio-tools.md`, refused where the planes face too many ways, and moved with its parents when the part was laid on another face. A project file with one of these does not open in an engine before it. |
| X11 | the app's half built 24 December (`studio/asmeant.js`, `asmeantmaths.js`; the standard sizes moved to `public/mesh/standardsizes.js`, which the report uses too). "Fit as meant" on Reference, and "As meant" for several regions picked: flat, round, coned and ball faces are fitted in the page, free, then again with what is ticked held and the rest left free. Offered: one direction (or one of the part's own axes, or square to another), one size, one axis, a circle about another's axis, evenly spaced, one plane, the zero point; for each size, pitch circle, height and cone angle the nearest round number and, for a diameter, the nearest standard. Each says how much worse the faces then miss their scan, in the scan's own scatter; up to one is ticked, up to three offered. The bench flange (171,080 triangles, twelve faces): the six holes read Ø6.602 to 6.606 free; held they are Ø6.6, evenly on Ø46 about the bore, along Z, each missing by 0.022 to 0.023 mm where its own fit misses by 0.021 to 0.023; Ø6.3 typed is said to be wrong of all six before OK. **What is made:** a flat face becomes a plane, and since 25 December a round face a cylinder, and a coned or ball face its cone or ball, by the engine's `cylinder-coords`, `cone-coords` and `sphere-coords`, with the length the region has; they do not follow the scan if it is fitted again. The same by hand is *Round by numbers* on Reference (`studio/roundform.js`, `roundmaths.js`): typed, drawn as typed, or begun from a fitted one or a round region that is picked. A cone longer than its point is refused before OK, in plain words. Left in the app: an element or a point already there to hold to, and the free number in the boxes of the single fits. Not tried on a real scan, nor in the browser with a cone, a ball or a leaning direction. |
| X16 | built 24 December (`studio/wizards.js`, `wizardmaths.js`): extrude, revolve, pipe, loft and simple solid (cylinder, cone, ball, ring, and a box from one flat face: `boxmaths.js`). The box takes its sides from the walls beside the face, a pocket from its floor and the walls that rise round it; a side with no wall scanned ends where the face does, which is said, as are walls that lean and a face that fills little of the box. The bench block by its top: 30.00 × 50.00 × 13.95 mm (30, 50 and 14; its underside was not scanned). Each builds at once in the engine, a number changed builds again, and one Undo takes the lot (until the window is reloaded, then step by step). On bench scans, no number typed: plate in one box 99.5 % within ±0.1 mm; bracket in five (its profile, four holes) 99.5 %; shaft in two 99.7 %; flange in two 98.8 %; a made-up tube Ø 8 / 5 with a bend, found as 8.01 / 5.00 and radius 12.0, 97.9 %; the housing's outer and inner walls with their draft, 54.7 % without its dome and ribs, which no wizard makes. What was not scanned is closed straight or square across, and said. A made-up handle lofted through five cuts holds 98.3 %. On a real scan, the fridge bracket, two boxes made an ordinary sketch and extrude each, but the part is moulded, its walls leaning and its edges round, and 53.6 % is all they hold: its faces want many boxes, and rounds after them. |
| X16, every region | built 24 December (`studio/everyregion.js`, `everymaths.js`; *Solid › From regions › Every region*): the wizards' own builds, tried over the regions the part does not go over yet, the largest first. The first shape is the best of up to a dozen or so tries; after it a feature stays only where the scan within the tolerance grows by a third of what its regions are of it. It ends when nothing helps, at 60 tries or 48 steps of the history (the engine keeps 64), or by *Stop*, which keeps what holds; *Cancel* takes all back, one *Undo* after *Keep* too. It lists the regions the part does not go over, each a button that shows it: rounds for Fillet, chamfers for Chamfer, free surfaces, those nothing fitted better on, those a feature was made of and does not reach; and every try with what came of it. Share of the scan within ±0.1 mm, no number typed, beside a whole run of the built-in route on the same machine: plate 99.5 % (built-in 99.4), bracket 99.5 (99.7), flange 98.8 (99.6), shaft 99.7 (99.9), link 95.8 (95.7; its broken end), block 79.6 (92.7: its step and chamfers left), housing 54.7 (99.4 by the moulded route: its dome and ribs left), bolt 36.4 (99.8: its thread left), the fridge bracket 74.1 at the 60 tries (84.7). In 4 to 34 s, the fridge bracket 202, with the machine quiet; three times that beside other work. So it does what the built-in route does on plain turned and pulled parts and less on the rest, and does not take its place: the route goes on as it is. No rib, thread or free surface is made by it. **Rounds and chamfers since the same day** (`edgemaths.js`): last, the engine reads the part's sharp edges against the scan, those a region stands along are taken by size, eight sizes at most, and each stays where the fit grows by more than chance. Where edges are rounded or bevelled over more than 2 % of the scan, a plain box with its rounds is weighed against the other first shapes: an outline that holds the rounds itself lets none run past them. The bench block so went from 79.6 to 92.7 % (box, four chamfers in one, two stepped bores, the pocket; 13 s), a made-up block with its top edges round from 95.9 to 99.5 with two features. One round all over came to 98.0, some of it by balls and cylinders added at its cut-off foot. Plate, bracket, flange, shaft, link, housing and bolt stay as they were. The fridge bracket stays at 74.1: of its rounds the kernel took one size, refusing the rest where a chain of edges does not round, and the run took 265 s, where it took 162 without them on the same evening. |
| X1, the measuring | done 24 December (`docs/cleanup-measurements.md`, section 14), on an RTX 5070 Ti with the setting that thins a scan raised: the four things asked hold on the mesh of 4.36 million triangles, and one of 10 million works whole. Not tried: more than 10 million, another card or none, a computer with less memory. The mending: done the same day (`src/studio.js`, `regionwork.js`), on the same meshes with other work running beside it. The engine is asked after a change only for what is shown, a save of a large scan waits for a pause (two minutes of changes at most, which an engine that stops would lose), and a selection's points are looked up faster: an extrude 18 s before, 1.3 after; within some 13 s of opening 10 s, as the kernel is still being handed the scan. Opening, 13 to 14 s before that afternoon, takes 10 to 11, of which 8.4 are the engine loading the scan. |
| X29 | built 24 December (`studio/dock.js`, `livefield.js`, `live.worker.js`; the measure itself moved to `public/mesh/signed.js`, which the service uses too). "Accuracy" at the window's foot and on Inspect opens a column down the right, kept for the next time: the share within the tolerance, the spread, a histogram over the colours, the tolerance and the range typed or dragged on the bar (for the panel alone; the part's own stays), "Only what I am working on" (what is dragged, or the face, feature or region picked), and the review's worst places. While a handle is dragged every point of the scan is read against the light ghost: an extrude straight out of its sketch, a revolve without a pitch, a round on edges between two faces. On the bench bracket (61,667 points, Chrome on an RTX 5070 Ti): a corner's round dragged from 1 to 3.8 mm, 43 readings a second (10 asked), the longest wait 35 ms; at rest 99.5 %, `reverse_body_compare`'s own figure. An extrude dragged up from a face: 44 a second, and the figure at the end of the drag (0.089 mm typically off over 61,530 points) is the one read from the part the engine then built. At rest the share for the whole part is the engine's; all else, and it says so, is the app's measure. A part never built by the app has its readings made in the page, without the scan's normals, so a point on a thin wall may be read against the wall's other side. Left: an extrude with a draft, from a face or slantwise, a loft and a chamfer are coloured only when the drag rests; the ghost of a feature opened again likewise; the open sketch is not among the things compared, for the sketch window colours its own cut. Not tried on a scan of millions of points. |
| X40 | built 24 December (`studio/pickbar.js`, `takes.js`, `windowpick.js`, `windowmaths.js`, `edgewalk.js`). The eight kinds as small pictures at the foot of the view, Alt + 1 to 8, Shift + click for one alone; a tool's Pick sets them to what its field takes. With no tool open a click takes regions, elements, sketches, faces and edges, as before; points, corners and bodies are off until pressed. A window takes one kind at a time (the first of regions, faces, edges, elements, bodies there is any of), of the part only what is seen; sketches, points and corners it does not take. The list lights each thing as the pointer goes over it, and a region chosen in it ticks Regions on. Several faces go to Round, Chamfer, Move a face and Delete a face together, several edges to Round and Chamfer, several bodies to Move the body; of more than one body, the first's. On the bench bracket in Chrome at 1200 and 1000 px wide: a loop gave four edges and one window thirteen more, all seventeen in one Round, built at 0.4 mm; the region under the base picked from the list with the body in view. Not tried: a pen or a finger (they draw no window), a part of thousands of faces. |
| X13 | built 24 December (`public/sketchtools.js`, `sketchtext.js`, `sketchmore.js`, `sketchpart.js`), in both windows' editor. A second row of tools, each with a key: Slot, Polygon, Ellipse, Text, Trace; Mirror, Offset, Row (in a line or round a point), Round a point, Extend, Split, Chamfer; Shift and a drag draws a window, Ctrl + A takes all. *Trace* is the fit on a stretch and the stroke recognised in one: a stroke along the cut puts a line, an arc or a curve on just that stretch, one all the way round a circle, a rectangle, a slot or a hexagon. Copies made by Mirror are held symmetric. In Studio *Part's edges* shows the body's edges and its cut at the sheet, each taken in by a click as a piece tied to its edge; the main window, whose sketch has no body beside it, has no such button. The fulcrum's profile was redrawn from nothing in Studio with a slot, its lines and arcs, an offset, a mirror and trims (28 steps): as an extrude of 3 mm it holds 637.82 mm³, where the one fitted by the engine holds 636.04 (0.3 % more; the points were put by hand to a hundredth, not taken from the fit). A trace round its hole read Ø 4.003. In the main window a slot was drawn and mirrored on the bench plate and kept by Done. **Found on the way and put right:** Done in Studio sets the sketch whole as one step, and the engine then joined ends that only lay near each other and solved afresh: this redraw moved by up to 1.6 mm. It is now set with the relations it has and no more, and where it would still lie elsewhere (over 0.005 mm) its steps are played again as they were made, which leaves several steps of undo in place of one. Not there: an ellipse is a closed curve through points, not a piece with two radii (the engine has none); text is outlines, not to be typed anew. Not tried: a pen or a finger. |
| X37 | built 24 December (`src/cadties.js`, `cadscript.js`; the Fusion add-in's `runner.py`). Each relation and size of a sketch goes over after its pieces, one that a parameter drives as a dimension tied to it, a sketch's plane with its offset's expression; what a program refuses is taken back, named, and its pieces are held where they lie. **FreeCAD 1.0 and 1.1, run here without a window:** the plate's sketches are fully constrained, nothing left out, the body valid with 21,435.817 mm³ as in the engine; the bench block likewise, and its height set to 20 gives 20. A third part, made for this (a bore pattern sketched on the top face, a slot at an angle on a plane 4 mm up, both by parameters): 19,624.588 mm³, and 28,624.588 once its height is set from 14 to 20, both the engine's own figures; the counterbores went up with the face, and the slot's plane, the pitch and the width followed their numbers. Two faults found there and put right: a parameter named as a unit or a cell (h, z1) stopped the whole macro, and now gets an underscore in FreeCAD's sheet; a symmetry about an axis was refused after a level line, and now goes first. **Not run:** the Fusion script and the SOLIDWORKS macro are held only by tests with a stand-in for each program, so the half of "Done when" that names Fusion is still to be seen, by you. |
| X23 | the app's half built 24 December (`studio/patchform.js`, `patchmaths.js`): *Fit a surface* takes one or more regions, or what is selected, and draws the net on the scan with how far it lies off, redrawn as the two sliders move; *As the scan suits* picks the smallest net that follows nearly as closely as a fine one; how far it reaches past the region is an arrow dragged, or a slider. OK makes the engine's own surface with those numbers. On the bench housing's roof (3077 mm², a scan of 298,156 triangles): a net of 8 × 12 suggested, typically 0.018 mm off, 0.17 at most, 99.7 % within ±0.1 mm, the engine then reading 0.027 and 0.36 over its own points, which go to the region's very edge; the fit takes some 20 ms, and a step of a slider was on the screen after 0.03 to 0.27 s in a Chrome without a window. The old form by numbers is *Surface in a box*. **Built 25 December** (`studio/patchsides.js`, `flowarrow.js`): *the flow turned* by an arrow in the view or a slider, or *As the scan runs*, which reads the way the scan bends off a fit (none on a dome, which bends alike both ways); *an edge held* by a click on it, tangent, again touching, again free, to the face found beside it, the engine's own surface then drawn with the gap and the angle it reads. **"Done when" is met on a made scan** (a domed roof of 60 × 40 mm that goes on into a round of 5 mm, 56,342 triangles, the wall and its round modelled): the region, the edge, OK, 10 s in all; 0.000 mm and 0.01° off the round, the surface typically 0.020 mm off its scan (0.024 left free) and 0.164 at most; touching instead, 0.000 mm and 3.4°. **For the engine:** a region that ends a hair before the face's own beginning is refused as if no face lay beside it (row 7 (j) of `FEATURES.md`'s engine table); the box takes one vertex of the scan more, just past it. **Reviewed 25 December:** on two real scans the seam meets its bar of 0.5°: 0.000 mm and 0.02° on the bracket, 0.000 mm and 0.00° on the charger, but there with an edge that does not run along the face, so that the surface left its scan by 1.6 and 2.2 mm; the box now says so, says in red an edge more than 0.05 mm or 0.5° off, and why an edge cannot be held, by its number. After the scan is aligned again an edge is held as before. Opened again from the History the form names the edges 1 to 4, changed there by numbers. Left: a real part whose surface keeps to its scan and to a face along its long edge; an edge laid on another fitted surface is refused where that surface ends short of it. |
| X24 | a surface seen by itself built 25 December (`studio/sheets.js`, `sheetmaths.js`, `src/studiosheet.js`), by the engine's `reverse.export.stl { surfaces: true }`: every open surface is drawn in Studio's view as a body is, beside the scan, coloured by its miss in *Deviation*, hidden by its tick, and picked by a click, which offers Thicken, Extend, Move and Check. It is read again only where it was changed. While a cut's pieces are shown they stand in its place. Tried on two fitted halves of the domed roof beside a solid, light and dark. Since the review (25 December) they are picked by a window with Shift held as well, stay out of a second view that shows the scan alone, and *Cut and sew* and *Cut, keep a side* are offered for those picked: three sheets made a closed solid of 16,189 mm³ without the ribbon. Left: a real scan and a tutorial followed by hand |
| X25 | the app's half built 25 December (`studio/autoform.js`, `automaths.js`): *Automatic surface* on Surface, in the place of *Patch network*. Two ways in plain words, the one the part suits chosen by how much of its scan is flat, round and the like; as many patches as it needs, or a number on a slider (24 to 1500); the time told before, by the patches and this computer's own pace, and counted as it runs; *Stop*, 6.5 s on the screw and the charger (an engine that does not hear is started afresh, with the part put back as it was saved just before; the undo steps before it are gone then), under a second evenly; given up after nine minutes, and said so before it starts where that is likely. The result stands in the view before OK with the share of the scan within 0.1 mm, what of it was made up over holes, and the places it went past or folded, each clicked to see it; OK is one step of undo; opened from the History it can be read again and laid out again. **Measured in the window:** a pebble, 60 patches asked, 46 made, closed, all within 0.1 mm; the scanned screw (89,018 triangles), 378 patches, closed, 100.0 % within 0.1 mm, 0.21 at most, three small folds listed; 278 s with six others at work on the computer, 45 s in the engine by itself. **The automatic route:** a part beyond the profiles is now laid out evenly (`src/details.js`). In the three minutes it has, on the loaded computer: the screw closed in 114 s, 99.97 % within 0.1 mm; the fulcrum in 145 s, 97.8 %; the charger in 146 s, 95.8 %, 3.3 % of its scan in pieces apart and left out. By the edges alone, as before, the screw and the fulcrum came out open after 103 and 136 s; by the edges with the even net behind them none of the three was done after 180 s, though it lies closer where there is time (the fulcrum 99.7 %). It is still kept only where it fits better than the best profile, and the log says where something of the scan is missing from it or made up. **A whole run that comes to it**, a moulded cap at ±0.05 mm: not done in the 180 s, so left off, and the part stays at its best profile (1.4 %). A cap open below with a hole, in the window: 98.4 % within 0.1 mm, closed, half of its skin made up; asked for 60 patches it took 295, which is said now. **Left:** a whole run in which the even patches are kept, and the same against the way before; a slider's number for the automatic route; parts of millions of triangles |
| X26 | built 24 December, but for the body's edge (`studio/networkform.js`, `networkmaths.js`): *Draw a patch network* on Surface. Curves are clicked along the scan, joined where they meet, each region they close filled at once; a point or a curve's grip is dragged, a curve dragged out makes the next patch, C makes a crease, the wheel changes the spans, Delete takes out; *Find creases*; *Show how the scan bends* colours the scan in the view, worked out in the page; a curve among several that the engine cannot lay is left out and said; a row a patch with its net and its miss, and the line of patches, worst angle and worst gap. All of it is one step of undo. On the bench housing's roof a grid of 2 × 3 patches was clicked in 22 s, each typically 0.015 to 0.016 mm off and 0.054 at most, the worst angle 0.00°, no gap; a point dragged, a crease put on and taken off, the spans changed, a seventh patch pulled out and a curve taken out, and one Undo took all of it back. **Slower than asked:** a change took the engine 0.1 to 0.5 s (a quarter of a second asked), for the engine makes each change a step of its history and builds it. Not built: a body's edge as a boundary, in contact or tangent (the engine has it, `along` and `side`; the form *Patch network by numbers* does not show it either), and a click that puts a new point into a curve. **"Done when" could not be tried:** the scooter cover's scan is not among the test scans. |
| X14 | built 24 December (`public/sketchheld.js`, `sketchsizes.js`; `src/chosen.js`), in both windows' editor. The engine counts a piece fitted to the scan as held, so the page reads what holds each piece off the sketch's own relations and dimensions: held, held by the scan alone, free, held too much (a dimension that says what the others say, one not met, or what a step was refused over), each in its colour, counted in the bar. What the pieces nearly have (`reverse_sketch_candidates`, within three sigmas, less what is said already) stands as faint marks on the sheet to click, or all at once. *Size it all* puts on the dimensions that are missing, no more than are: round within the cut's scatter on those pieces, else measured; those assumed read ≈ and go into the report with what was chosen. A dimension's measured, round and standard numbers stand under it; Tab steps through them. **On the bracket's scan the outline went from fitted (4 pieces held by the scan alone) to fully held in two clicks**, 40 and 50 mm for 40.00 and 50.00 read. Left: a curve's own points stay free (the engine takes no "fixed" on a piece that is there), and the numbers are chosen one by one, not against each other, but for walls a few microns apart, which are left as measured. Seen in both windows |
| X32 | built 24 December (`studio/history.js`, `groups.js`, `featurecopy.js`, `copyform.js`, `waiting.js`; `src/studiogroups.js`). A row, several taken with Shift, or a group is dragged, or moved with Alt and an arrow; what the engine refuses is said in its words. Groups are the app's own (the engine has folders for bodies alone), kept beside the part: features that stand together, folded under a name, copied, suppressed and moved as one. What a feature is made on is read off the faces and edges it takes too, not off `uses` alone. *Hold the rebuild* keeps changes to what stands, order and parameters in the window and sends them as one batch built at its end; one refused, and none is done. **A pocket's sketch, cut, round and hole were copied to the disc's other face in one action**, one step of undo, the body valid, and the copy's depth changed alone; three held changes built in one go. Left: new features and sketches are not held, for they are picked on the part; a feature that goes by an axis of the part, or by an element, cannot be copied and says so; relations to the part's planes and edges stay behind, counted. Dragged with a real mouse after: a row to another place, one refused, into a group and out of it, and to the end by the room under the last row (that room took nothing before) |
| X15 | built 25 December (`studio/curveform.js`, `curvemaths.js`, `curveline.js`; the engine's kind `curve`, at `1aa1b48`). *Curve* on the Reference tab reads a line in 3D off the scan seven ways: places clicked (on the scan, in the middle of a tube, or where they are put; followed over the surface between them or not; closed), a sharp edge, a face's rim, where two faces would meet, a sketch projected, a tube's middle, beside another curve. Places are dragged, put between by a click on the curve, taken out with Ctrl and a click, Delete or Backspace; the curve stands in the view with its length and, over the tolerance, the place it lies furthest off the scan. OK leaves one step, with a sketch across its start where that is ticked. Kept, it has a group of its own under Objects, is drawn as a reference is, opens again from its row, and what it leads follows. **The bent tube of the bench (Ø 8, scan noise 0.015 mm): six clicks along its middle, a Ø 8 circle swept along that lies 0.019 mm rms off the scan's wall, the traced route's 0.016 mm, on the same 9,785 points, all within 0.1 mm.** On Artec's scan of a screw: the thread's crest as a crease (0.019 mm rms off the scan), places along the shank (0.003 mm), a rim, two flats of the head carried on to their edge (0.13 mm off, as it is worn there); the middle of the shank is followed, but a trace stops where the head and the thread change its size, and says so. A made-up part with two curves updated, opened again, a curve dragged and what it leads built anew. It makes no body and is not in the STEP; the report and the CAD scripts name it with what it leads. A trace ends short of the tube's end by what the scan lacks there (57.04 and 56.21 mm read of the bench bar's 57.71), and beside another curve, past the scan's edge, it can lie 0.17 mm off while it says 0.07: the box says both. **Tried once more by another hand, 25 December:** a press dragged over the scan put a place where it was let go, an undo with the box open left it showing what no longer stood, a suppressed curve was told as "mm long", one on a body as so far off the *scan*: all mended. A curve beside another and a sweep's twist have their number in the part's tree, for a change by hand, by the app's model or by *scan2cad_set* (2.6 mm and 25° set and rebuilt). Forty places take 11 s, one by one. Left, in the engine: a curve on the rim of a hole goes over to the nearest rim left, without a word, when the hole is taken away; the box says so. Not built: a curve blended between two others, a spiral. |
| X17 | built 25 December: the engine's sweep and loft in their boxes. *Sweep* takes a curve or a sketch as its path, further sections, one or two guides, how it stands (square, parallel, one side up) and a twist; *Loft* guides, each end square, tangent or a way of your own, and the last section joined to the first. Each seen in the window by its volume: Ø 10 to Ø 18 over 40 mm 6,325 mm³, a square twisted by 90° 2,560 mm³, both as reckoned. **A duct from a 14 × 18 mm rectangle to a circle of Ø 14 on a bent path is one feature, valid and closed**; with a mouth so wide that it folds in the bend it is refused with the place and the radius. Six circles of Ø 10 round an axis, joined and the last to the first, make a ring of 14,740.6 mm³ (a true one 14,804.4); two sections are refused. An end left tangent, seen in the window: a loft from a block's top face, edge on edge, up to a smaller rectangle leaves its walls without a crease (31,315 mm³ of loft); it is to be had where the section has the very outline of a body's face, and the field says so. Sections picked out of their order, and a guide that does not touch the section, are built by the engine without a word: the box now says which. A section that does not stand on its path, a path too tight for it and a corner beside a bend are refused with what to do. **Against a scanner's scan** (a pistol grip): 36 mm of the handle along its middle through three sections read off it, one valid solid of 47,952 mm³ in 5 s; the scan's points by it lie 0.17 mm off at the median, its ribs and inner walls counted, so that this is no measure of the sweep. A curve clicked over its top with its bumps is too tight for a section that wide, and refused. Not tried: the wing of the agent rounds. |
| X20 | built 24 December, along a curve on 25 December (`studio/repeatmaths.js`, `repeatform.js`): *Pattern of features* on the Solid tab, and *Make the pattern* under what "Repeats round an axis" answers. Round an axis, in a row, a grid or along a curve or a sketch's line; what is made on a feature goes along, ticked. Since the engine's `7d8cde7` it is one step, the engine's own pattern of `features` with `skip`, in place of seven or more; double-clicked it opens in the same box, its copies on the part, and only what is changed is sent, so that a count driven by a formula stays so. A part saved with the steps of before opens and changes as it did. Each copy is held against the scan's surface before anything is made: one with less than half of what the scan shows of the first is red. **A disc scan with one of its six holes missing: the count, one click on *Make the pattern*, and number 4 is red (0 % within the tolerance, the others 100 %)**; left out by a click on its number in the view, the other four made in under a second, the body valid, 26,860.62 mm³ as reckoned, a radius changed after carried to them all, 89.1 to 100 % within 0.1 mm; opened again, another copy left out in its place. The same about an axis pointing down: the numbers are the engine's. A copy that lies beside the body, or would stand apart from it, is said by its number. A pocket with its rounds, four times with one left out, 116.57 mm³ each as reckoned. In the CAD scripts a pattern of features comes into FreeCAD and Fusion as its body and is named for SOLIDWORKS; a pattern drawn in its sketch leaves out what is left out. The scan was made from a model of this app's (clean), not from a scanner. A part saved with the seven steps opened in the window, one of its patterns made three (26,577.87 mm³ as reckoned) and taken back, the hole's radius changed (27,646.02 as reckoned), updated by the button and opened again. **Along a curve:** a hole of the bench plate five times along a curve over its top, evenly to its end, one left out by a click in the view: 100.1 mm³ less for each, as reckoned; opened again, a sixth, then the same as a row. Turning with the curve is off at first: the copies then lean with it as well, up to 1.7° on that flat top by the scan's roughness, which the box says once it is ticked, for a curve and not for a sketch's line, and the engine has no way yet to turn them about one direction alone. A curve made after the hole can be taken too: the pattern then goes after the curve. A real part's FreeCAD macro, Fusion script and SOLIDWORKS macro name it, "of Hole, 4 in all along Row line". A body by itself stands along a curve too (*Pattern*). A spacing the other way along an axis for the engine: row 8 of `FEATURES.md`'s engine table. |
| X42 | its own keys built 24 December (`public/toolkeys.js`, `app/studiokeys.js`): Settings › 3D view lists Studio's tools, each to be given a letter, alone or with Shift; a key another tool has goes over and is said; S and F stay the window's own. Kept with the settings (`ui.toolKeys`), shown in the tooltips (which had lost their keys once a tool's state was drawn: mended), Studio's Keys and Help › Keyboard, and in an open Studio window once saved. **Not built: the two programs' mouse schemes.** Design X's maker's guide could not be read again on this day (the file is too large for the reader used), and no other page of its maker's gives it. A university's guide to its forerunner, Rapidform XOR3, has the right button turning, Ctrl with it panning and Shift with it zooming: to be confirmed in Design X's own Mouse Help before it is offered as Design X's. QuickSurface's waits for you to tell or show it |
| X30 | built 24 December (`studio/shapepanel.js`, `shapelook.js`, `bodymaths.js`, `body.worker.js`, `dockhead.js`; `src/bodyshape.js`, `POST …/studio/body`): *Shape* on Inspect, a panel down the right that shares its place with Accuracy. **Bends** (blue hollow, red bulging, full at a radius of your own or the part's usual one), **Stripes** and a **Room** mirrored in the part, **Edges** (touching, tangent, bending alike), **Draft** along an axis or square to a picked face, undercuts red, and **Walls** with the thin places listed. What is under the pointer is said; places are listed and turned to; it follows a rebuild and a cutaway cuts it. Nothing was left to the engine: the bends and the edges are read off the surfaces themselves by the kernel the service has (an edge at up to nine places along it: under 0.5° is tangent, bends within 5 % alike), so they are as true as the STEP; walls and undercuts are rays on the part's triangles, exact between flat faces and up to 0.1 mm short between round ones, and the thin places listed are read again off the surfaces (a made-up pipe of 2 mm: within 0.002). **A made-up cover with a round on one edge and a rib inside, in Chrome:** the round's two edges read tangent within 0.000° with R 1.20 against flat, the 37 others touching, the roof's at 90.0°; pulled up, the rib's top with the wall and roof it shuts in are red, 566.7 mm² in one place (570 by hand), and pulled along the cover nothing is; its 1 mm rib is the one place under 1.2 mm. Draft and walls took 0.5 to 0.6 s for some 60,000 places, the rest under 0.05. Not built: torsion and straightness of curves, the open ends of a sketch. Tried after: a plate of 240 holes (260 faces, 528 edges) beside a second body, either hidden or both, dark, in inches, in the chosen one of two views: walls in some 2 s and draft in under 1 once slender triangles were no longer cut up for nothing (10 and 3 before). Not tried: a card slower than this one. |
| X22 | the app's half built 24 December (`studio/wallread.js`, `wallmaths.js`): *Read the wall off the scan* under the thickness in Shell and Thicken. 12,000 places spread over the scan are looked in from, square to the skin with its noise evened out; the thicknesses many of them agree on are the walls, at most three, each with its spread and its share of the skin, and a press for the round value within that spread and one for the wall as read. For Shell a wall is less than half the scan's least size; for Thicken only the scan within 1.5 mm of the surface is read. **The bench housing (298,156 triangles, a 2 mm wall and 1.2 mm ribs) reads 1.999 mm ± 0.013 on 45 % of its skin and 1.199 ± 0.012 on 22 %, in 1.3 s with the scan's loading**; one press puts 2 in the field and the shell is made, no number typed. The body shelled there was a plain block, not the housing modelled. Beside a plane fitted to a side of the housing Thicken read 1.999 ± 0.013 on 68 % of the places and made the wall of 2 mm; beside its roof it said that no wall is there, and the roof's underside is indeed not in that scan. Where it thickens along the part the range is said, and its middle offered (a unit test alone). **Faces given their own thickness built 25 December** (`studio/shellaids.js`, `faceskin.js`), by the engine's `walls`: *Walls of their own* in Shell, each with its faces picked in the view, outlined and marked there with its thickness, and *Read the wall off the scan* under each, read over those faces alone. On a made-up tray with walls of 2, 4 and 5 mm the side read 3.999 mm ± 0.015 and the floor 4.999 ± 0.013; made by presses, the body has 23,400 mm³, as by hand. A wall's thickness takes a parameter and follows it (4 to 6 mm: 17,568 to 19,584 mm³, as by hand); a wall is taken out again; opened again it reads as before. On the real scan of a folded sheet bracket the top read 1.307 mm ± 0.013 and a side 1.281 ± 0.048 (1.314 and 1.325 by the scan's own triangles), and it was shelled at 1.3. With a hole in the scan of its floor the tray's walls still read 3.999, 4.999 and 1.999. Three walls of a tray made 24,750 mm³, as by hand; where a change above takes a wall's face away, the History and the box say which and what to do. **Left to the engine:** a `"fit"` that follows the scan at a rebuild. |
| X19 | built 24 December (`studio/holemaths.js`, `holeform.js`, `thinmaths.js`). *Screw hole* on Solid: plain, counterbored, countersunk or tapped, its sizes by the screw and the fit off the tables the report has (countersunk heads by ISO 10642, a counterbore as deep as the screw is thick), each to be typed over; placed by clicks on flat faces, by walls picked on the scan, or by *Find them on the scan*. A hole is read whole: walls on one axis, pieces the noise cut apart joined, a bore whose middle was not seen joined too, its head by its own cylinder or cone, through or how deep. Holes of one size are one row; each is one name in the History, all one step of undo; *Pattern of features* takes one as it stands. **The bench block's two holes read as 2 × M6 counterbored, Ø6.6 with Ø11 × 6, in 2.0 s with the regions cut, and were made in 1.3 s**; the plate's four and its bore, the flange's six and its bore, and the hexplate's five were read right (not all were made). A made-up scan, 0.015 mm of noise, with an M5 and an M4 countersunk, an M4 counterbored, a blind and a through hole came back as those five, and the block with them is 100 % within ±0.1 mm. A countersink of 82° takes out what it should by hand to 0.03 mm³ in 284. *Thin wall*: lines and arcs of a sketch given a thickness, to either side or half to each, pulled a distance or until the part, with draft, the ends carried on to the part by rays; joined, cut or a body of its own. In a tray it added 853.646 mm³, by hand the same, and the body is valid. **Built 25 December** (`studio/lineaids.js`, `acrossmaths.js`, `thinends.js`): the thin wall is the engine's own and follows its line, curves through points and closed ones too; the pieces that carry its ends on are drawn in its sketch and held to it, and go so far into the part that a draft leaves no gap there. *Rib*: an open line filled in its sketch's plane as far as the part. Both draw their band at the line, and *Read it off the scan* looks for the wall to both sides of it, ever deeper: its thickness there, its draft, and whether the line lies in its middle. On the made-up tray, a rib of 2 mm at its top with 1.5° each side: 1.999 mm ± 0.014 and 1.50° for the rib, 2.786 (2.786 by hand) and 1.50° for the wall from its foot; both added the volume worked out by hand to 0.1 mm³. The end plate of a real sheet bracket read 1.303 mm ± 0.053, leaning 0.38° (1.25 to 1.40 mm by the scan's own points up its height). A part with the old second sketch opens and changes as it did. The part made longer or shorter later does not redraw the wall's ends: the History says *ends free*, and *Carry the ends on anew* in the box does it (a wall side made thinner on the tray: 23,226 mm³ short of it, 23,280 anew, as by hand); an end on another line of the sketch, a T or a Y, is left as it is, and one of a curve is said not to be carried on. A part made by the app of before opens, changes, is undone, built and opened again with its old wall. The bracket's plate, made as a wall 1.6 mm at its foot with the draft read, had 33 % of the scan in reach within ±0.1 mm, for it leans 0.85° as a whole; *Lean it 0.85°*, now offered, brought it to 75 % (its line was placed by hand). **Left:** a rib cannot be repeated, the engine takes a thin wall alone; inch screws in the box (the report has them); a tapped hole is not told from a plain one on the scan. Tried after: walls on a body's own face, round a closed outline and as a groove, each to the mm³ as by hand; the block's scan turned aslant (its two counterbored holes found and made in 1.6 s, a countersunk one clicked on the slanted face right to 0.01 mm³); all in inches. On four real scans the holes found were plain ones: **none of the scans here has a countersink**, so that is proved on made-up scans alone |
| X18 | in part built 25 December (`studio/roundaids.js`, `roundread.js`), by the engine's `full` and `between`: *What to round* in Round, edges, **a whole face** or **between faces**, also offered beside a face and beside two of them. The faces are outlined, a round between two has the handle on the edge they meet in, and *Read the radius off the scan* stands under the radius, for edges too. On the made-up tray a rib's top of 2 mm was rounded whole, and again when its parameter made it 3 mm; a corner of 3 mm read R3.007 ± 0.006; on the real sheet bracket its bend read R2.581 ± 0.050. One round was turned from between faces to a whole face and to an edge. Where a face is too wide the engine says what radius its edges take. **Not possible in the engine's kernel:** corners set back where three rounds meet, rounds that keep curvature across their seams, and a whole-face round over a top that tapers. A round between faces is read again once it stands, on the part as it was before it (R3.007 ± 0.006 on the tray; both bends of the bracket together R2.627 ± 0.055, by circles fitted to the scan's own triangles 2.58 and 2.35). The main window's list, `scan2cad_set` and *Change in words* change its radius, a rib's and a thin wall's thickness and each wall of a shell's own; a whole-face round has no size of its own. |
| X33 | built 24 December (`src/variants.js`, `studio/variantsform.js`): *Variants* on Solid. The parameters as a table, a column a variant, a field left empty as in the part; the table is kept beside the part. One is built at a time, its STEP written under the part's name and its own, an STL too where wanted, and the part put back as it was, also when it is stopped; one that cannot be built says why under its column and has no file. Saved one by one or in one zip. **A flange with its bolt holes and its thickness by parameters gave M6, M8 and M10 with an STL each in 2.4 s: 19,369, 17,957 and 20,562 mm³, as by hand, the holes in the three STEPs 3.3, 4.5 and 5.5 mm in radius, the part unchanged.** That flange was modelled for the try, on the bench flange's scan. Left: the files are not among the part's results and do not go beside the scan; a variant that leaves a feature out. Tried after: sizes that build nothing (said by the feature that failed), Stop at four moments and *Stop after this one*, the box closed meanwhile: the part, its parameters, Undo and Redo as they were each time; names with slashes, quotes, umlauts and Japanese, and the zip. M8/B and M10/B had written one file, mended. A table typed in inches (0.25, 1/4 in, 6.35 mm) makes the same size by each. Not tried: a part of hundreds of features |
| X45 | built 24 December (`public/theirnames.js`, `whereis.js`): *Where is it here?* under Help and in Studio's menu, some 100 answers to the names this document uses, by its maker each; a tool is opened from there in Studio. The same names are found by Ctrl+K, first where the name typed is theirs and none of ours begins so. What is missing here says so, with its item. The names were taken from this document, not read off the two programs again. An item built later is to have its entry changed there |
| X38 | built 24 December (`src/broughtin.js`, `bringbodies.js`, `cadscript.js`; the Fusion add-in's `runner.py` and `client.py`). As the part is finished, the rollback bar is put just after each feature a script does not make, the bodies it left are exported as STEPs, and the session is put back as it was (a fifth of a second to a second on the bench). They travel inside the script itself, packed (the bolt's 1.4 MB as 0.5 MB), so there is no second file to lose. Several such features in a row are one body, the last's; a surface comes in with the cut it makes. The body stands in the tree as "Thread M10 (its body, from a STEP)", the steps after it work on it, and the script says at its top and when it runs which came in so. It holds for what one program alone cannot build too: in FreeCAD an extrude up to a body whose distance is not known, in Fusion a sketch, draft or mirror that leans to the axes, a hole along a leaning axis, and a gear that is helical or stands on one. A spur gear goes over as the gear it is (`ROADMAP.md` A5). A feature the engine itself could not build is left out. Run in FreeCAD 1.0.1 and 1.1.1: all eight bench parts whole, six of them to 0.0001 % of their STEP's volume or better with every step native, the bolt with its thread as a body, exact, the moulded cover 0.03 % off with every step native. With the gears of A5, in FreeCAD 1.1.1: a hub with a spur gear and one with a helical gear, bored after, whole and to 0.0000 % with every step native; the body the helical one sends to Fusion, bored there in FreeCAD's kernel, the same. A cut or join that names no body, which the engine makes on every one it meets, stood loose beside the part in the scripts and was not said: it is now made on that body, and where it met several they come in as bodies. The wedge too, its freeform lump as a body, joined and rounded natively; its last chamfer (0.15 mm) FreeCAD refuses, named, where before a refused round or chamfer lost the whole body. Not seen on the cap: with no AI model the app makes only a rough block of it, in two native steps; its freeform body would be the wedge's kind. **Not proven: Fusion.** Its steps were run against a stand-in alone (`fusion_addin_test.py`); importing a STEP into the open design and copying its solids into the timeline is yours to try, with the bolt. An add-in from before this refuses such a part whole ("of different versions: get the add-in again"); every other part's plan is as it was. The SOLIDWORKS macro is unchanged: it names what it lacks, and waits for X36 |
| X39 | built 24 December (`src/stepchosen.js`, `steproutes.js`; `public/stepform.js`, `app/stepfile.js`, `studio/stepbox.js`), its coordinate system on 25 December (X8). "Another STEP" under More files (Engineer) and *Write a STEP* on Studio's Inspect tab open one form: the bodies ticked by name and colour, solids or their surfaces alone, AP214 or AP242 (as Settings has it at first), names, colours, millimetres or inches, and that IGES and Parasolid are not written. The file is the engine's own STEP with its text changed, so what the engine mended in it holds; one in inches or of surfaces is read back by Open CASCADE and its faces, its area and where they lie held to the part's before it is given. Seen on the nine bench parts, each four ways, the threaded bolt and the moulded cover with them (up to 15 s for that one, a second or less for the rest but the bolt's 2 to 3), and on a flange of seven bodies, one of them alone; saved from both windows. Not there: a surface body that is no patch network, which the engine leaves out of a STEP (row 10 of `FEATURES.md`'s engine table), said in Studio's box by name; a part taken apart into an assembly. Not opened in SOLIDWORKS or Fusion |
| X34 | built 25 December, on `7d8cde7` (`src/studiomesh.js`, `studio/meshform.js`, `sketchrefit.js`; `POST …/studio/mesh`). The part's project keeps the scan as opened; the edited mesh lies beside it (`studio-mesh.ply`), is put in when Studio opens the part and taken out when it closes. Every size is sent each time, as the engine keeps the last one given. An edit is one undo. It is kept by *Update the part* and there when the part is opened again; *Take back every edit* then gives the scan as opened back, but asks first, as the engine opens the part anew for it and the steps before it cannot be undone. Strokes of the brush are saved three seconds after they rest, against a crash. Regions go over to the edited mesh by place, as the engine lays its triangles in another order each time; after *Remesh evenly* too few still stand, the regions are dropped, the page says so, and an undo brings them back. Its case, in the window, on a made-up block with a dent 0.8 mm deep: the cut at 10 mm traced as six pieces with the notch; five strokes of the smooth brush; *Fit the sketch again*, new on the Sketch tab, made it four lines, the body 47,924 → 47,982 mm³, 95.0 → 96.1 % against the scan as opened, 96.4 % against the edited mesh by the panel's switch; the PDF says "Measured against the scan as opened" and still finds the dent. One point of the dent stayed 0.35 mm deep, others up to 0.22: that was the size, not *Keep sharp edges*: *Bumps up to* 20 mm on a dent 10 mm wide. With 10 and the edges kept, four strokes leave 0.10 mm; with 20 and them not kept, five leave the dent 0.90 mm deep and pull the faces round it out by 0.39. The box says how many points were left. On a scanner's own mesh of 288,582 triangles, in the window: a stroke 2 to 4 s, an undo 2 to 3, *Update the part* 29, opened again in 5; the edited mesh takes 5 to 7 MB, the regions 1.8. *Remesh evenly* refuses that mesh for its faulty triangles: *Repair*, new on the tab, mends them (20 found, none left), and the remesh then takes 93 s. On 3,427,250 triangles (only with the triangle limit in Settings raised): a stroke 28 to 35 s, an undo 15 to 24, *Update the part* 185, opened again in 21, the edited mesh 65 MB and the regions 20; an even remesh did not end in ten minutes, and the engine does not hear Stop in it: it is started afresh after 20 s, the edits before it kept (45 s in all until the part stood again). Left: a sketch on a plane that is not square to an axis is not fitted again; a wrapped feature on an edited scan is untried; a scan of points is meshed in preparation, and that mesh can be edited. |
| X35, the app's half | built 25 December, each run from the Mesh tab in the window on a made-up scan (noise 0.004 mm; the tube 0.002). *Take a feature off*: a boss 3 mm high, said to stand 3.01; the top there z 19.992 to 20.011, true 20. *Remesh evenly* to 1.5 mm: 19,328 → 7494 triangles, edges 1.67 mm in the mean, 0.198 mm off at most (at the rounded edge). *Sharpen an edge* rounded by 2 mm, both faces flooded: 90.00°, its points at x 30.000, z 20.000, true 30 and 20; it stops short of the corners, 37.5 of 40 mm. *Open edge* as a circle: Ø 20.00 mm, true 20. *Part the mesh* at 12.5 mm: 784.9 mm² below, true 785.4. In the window too: parted by a closed line into two pieces of 943.0 and 941.9 mm², the tube's edge smoothed, carried on and made straight. *Remove islands* takes loose pieces; it measures one corner to corner of its box. There is no parting by a surface. |
| the rest of X1 to X45 | to do: written 23 December, not begun. Checked against `FEATURES.md`, `STUDIO.md`, `ROADMAP.md`, the ribbon's list and the engine's reference at `e53f0a7` as not there; nothing was run in the app for this plan. The two programs' side was set against their makers' pages the same day (see Sources for what could and could not be read). |
| The check of 23 December | X1 to X45 set against `studio/merge` at `ca1fb3c`, by its `STUDIO.md`, `FEATURES.md`, `docs/studio-tools.md` and code: none is built there. Put right by it: X12 (the cut already follows a slider), X1's figures, Phase 0, the order, and the "Now" columns of sections 2 to 5, 7, 9 and 11. Nothing was run. |
| W41, W42, W60, W67, W68 | built 23 December (`STUDIO.md`'s own table says what was seen), as are W43, W47 to W51, W54, W62 and W63, which this plan counts on. Open there and in this plan's way: W82 (W78 and W88 built 24 December). |

## Sources

The app: `FEATURES.md`, `STUDIO.md`, `ROADMAP.md`, `CLEANUP.md`,
`server/public/studio/commands.js`, and in the engine
`plugins/reverse/guides/model-reference.md`, `plugins/reverse/README.md`,
`plugins/mesh-tools/README.md`.

The two programs, read on 23 December 2026, not run. Those at the end of
`ROADMAP.md`, and:

QuickSurface (its maker's own):

- [QuickSurface Pro](https://www.quicksurface.com/quicksurface-pro/), [the editions compared](https://www.quicksurface.com/compare-quicksurface-products/), [prices](https://www.quicksurface.com/price/), [FAQ](https://www.quicksurface.com/faq/)
- [What's new in 2027](https://www.quicksurface.com/whats-new-quicksurface-2027/), [in 2026](https://www.quicksurface.com/whats-new-qs2026), [QUICKSURFACE AI](https://www.quicksurface.com/quicksurface-ai/)
- [The workflow in nine steps](https://www.quicksurface.com/3d-reverse-engineering-workflow/), [the tutorials](https://www.quicksurface.com/?p=quicksurface_tutorials) (95 titles, a line and a video each)
- [The 2027 brochure](https://irp.cdn-website.com/15430313/files/uploaded/QUICKSURFACE_brochure_2027_WEB.pdf) (the ribbon and the Main tab's order)
- Second hand: [Novedge on QuickSurface 2024](https://www.novedge.com/blogs/news/quicksurface-2024-the-ultimate-reverse-engineering-software-for-parametric-design), [Shining 3D's EXModel table](https://www.shining3d.com/solutions/quicksurface/) (the same program under another name)

Geomagic Design X:

- Release notes [2026.2](https://s3.us-east-2.amazonaws.com/dl.geomagic.com/binaries/support/downloads/ApplicationInstallers/Design+X/GeomagicDesignX_ReleaseNotes_v2026.2.0_en-US.pdf) (2026.1 and 2025.1 beside it) and [2024.3](https://s3.amazonaws.com/dl.3dsystems.com/binaries/support/downloads/ApplicationInstallers/Design+X/GeomagicDesignX_ReleaseNotes_v2024.3.0_en-US.pdf)
- [The plans compared, 2026](https://digitizedesigns.com/wp-content/uploads/2026/10/Geomagic_DesignX_Plan_Comparison_2026.pdf) (its maker's table, on a reseller's site; which plan has which command)
- [The 2014 user guide](https://www.engineering.pitt.edu/contentassets/52314f399aba40fa86709314a569641c/geomagicdesignx2014userguide.pdf) (every command's options; old, so a name or an option may have changed)
- Second hand, for prices and the plans in words: [Optimum Arc](https://www.optimumarc.com/blog/design-x-go-vs-plus-vs-pro/), [Hawk Ridge](https://hawkridgesys.com/blog/from-go-to-pro-geomagic-design-x-software), [GoEngineer](https://www.goengineer.com/geomagic-design-x/)
- Not read: Hexagon's own product and plans pages (hexagon.com), which
  refuse a program's reading.

What could not be confirmed and is marked so where it matters: the list of
kinds Design X sorts regions into; QuickSurface's relations by name, its
mouse scheme, and the loops, pulled edges and mirroring of its Free Form.
User reviews of either were too few to lean on.
