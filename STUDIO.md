<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Scan2CAD Local: the window's layout, hand tools for cleanup, and Studio — the plan

**What comes next, across every plan,** is in `FEATURES.md` under "The order now (24 December 2026)"; it goes before the order in this file.

Written 23 December 2026, on `dev` at `15155ae` (0.12.0). Ids `W1` to `W40`;
`W41` to `W67` were added the same day by a review of every open plan,
`W68` to `W72` after it from what the first build left open or untried
([phase 5](#phase-5--after-the-first-build-a-review-of-every-open-plan-23-december)).

**What was asked.** Go through the window and find a better layout of its
tabs, features and buttons: Simple straightforward, Engineer easy to use with
every feature and as much freedom as can be had. A new window that exposes
the tools the way QuickSurface does. After a run, the result edited by hand
in both paths: in the cleanup path by lasso and plane selection and delete,
as Revo Scan does it; in the STL to STEP path with the features, tools and
layout of QuickSurface, FreeCAD and Fusion. Other things worth doing, said.

**What was looked at.** The window run from this checkout on scratch
folders (four copied jobs: a cleanup, three finished parts) at 1440 × 900,
both levels: the cleanup page, a finished part, Settings, New scan. All of
`server/public` read where it lays the window out (`index.html`,
`app/bench.js`, `app/tabs.js`, `tools/bar.js`, `clean/workspace.js`,
`viewer.js`), and the server's ways to the engine (`engine.js`, `live.js`,
`service.js`, `agent.js`, `enginetools.js`). The reference programs were
read from their makers' manuals and help pages, not run.

**Where it stands.** See [Where it stands](#where-it-stands) at the end:
each item is marked there as it is built.

## The short version

1. **The cleanup page has the right tools in the wrong place, and one fault
   that makes them hard to use.** Rectangle, lasso, polygon, brush, a cutting
   plane and Delete are all there, as a row of words over the view. But while
   a selection tool is held the view cannot be turned, moved or zoomed, the
   plane cannot be dragged, and nothing selects the mesh's triangles: after
   meshing, a lasso still selects points nobody sees. Phase 1 puts the tools
   in the view as a scanner program has them, keeps the view moving under
   every tool, and makes the same tools work on the mesh.
2. **A finished part can be changed in only a few ways by hand.** Numbers,
   sketches, faces deleted or combined, a round, a chamfer or a hole added.
   The engine can do far more (29 kinds of feature, reference geometry,
   suppress, roll back, reorder, patterns, lofts, freeform surfaces: 180
   tools) and the window reaches a few dozen of them. Phase 2 is **Studio**:
   a window of its own, laid out as QuickSurface is, with what Fusion and
   FreeCAD add — tools in tabs across the top, the part's objects and its
   history on the left, each tool's options in a box over the view — where
   every engine tool can be run on the part, and the result kept as a new
   version.
3. **The main window stays the short way.** Simple keeps one thing to do at a
   time; Engineer keeps its workbench. Phase 3 adds what was missing round
   them: a view cube and a cutaway in every 3D view, icons on the tools, a
   command search, Settings in groups, and the door to Studio.

## What the window is like now

How sure: **seen** (run and looked at), **read** (followed in the code).

### The cleanup page

- **F1 · seen, read · The view freezes under a selection tool.** `setTool`
  (`clean/workspace.js`) switches the orbit controls off and lays the drawing
  canvas over the view: no turn, no pan, no zoom until Turn is picked again.
  Right and middle drags draw too. Every scanner program keeps the view
  moving while a selection tool is on.
- **F2 · read · The cutting plane's handle cannot be reached under a selection
  tool**, for the same reason.
- **F3 · read · The mouse moves this view its own way.** The part's view obeys
  Settings › 3D view (Fusion, SOLIDWORKS, FreeCAD); the cleanup's has plain
  orbit controls.
- **F4 · read · Nothing selects the mesh.** With "Show: the mesh" a selection
  is still made on the points, its highlight hidden under the mesh, and Delete
  changes the cloud and marks the mesh stale. A stray flap of mesh cannot be
  lassoed off.
- **F5 · read · A selection takes what is not shown.** Points behind the
  cutting plane, and those of a scan switched off, are selected and deleted
  with the rest.
- **F6 · seen · The tools are a row of words that wraps.** Eight tools, a
  switch and six actions in one row, a second row for the view's choices
  ("Colour by" breaks over two lines at 1440 px); the plane's and the pairs'
  rows open above the view and push it down.
- **F7 · seen · What acts on a selection is far from it.** Delete, Keep only,
  Invert sit greyed in the tool row; how much is selected is a dim line under
  the view; Undo is in the side column.
- **F8 · seen · One 260 px column holds ten sections**, and the page scrolls as
  one piece: in Engineer "Add a step" and "Find" are two screens down, the view
  gone from the screen by then.
- **F9 · read · Small faults.** The brush has one size. The plane is the
  engineer's alone. The keys L, B, C work in Simple, where their buttons are
  hidden. I and K are missing from Help › Keyboard. A tool of the engineer's
  stays on after a switch to Simple. No standard views.

### A finished part

- **F10 · read · Hand edits stop at a few kinds.** `planEdits`
  (`server/src/model.js`) knows parameter, feature number, sketch, new sketch
  with an extrude, faces, and an added round, chamfer or hole. No feature can
  be removed, suppressed, moved or rolled back; no parameter added or renamed;
  no revolve, pattern, mirror, shell, draft, loft, sweep, boolean, thread,
  reference plane or freeform patch made by hand. The engine has a tool for
  each.
- **F11 · read · The only way to all of it is "Edit in Banana Scan…"**: the
  engine's own window, desktop app only, under ⋯, with another program's
  layout and language.
- **F12 · seen · The tools are words in a row**, ten of them in Engineer, with
  no pictures to find them by.
- **F13 · seen · No view cube, no cutaway.** Standard views are four buttons,
  in Engineer only; the inside of a part cannot be looked at in 3D.
- **F14 · read · No search of commands.** Thirty-odd actions across a header,
  a tool row, three menus and twelve Settings tabs.
- **F15 · seen · Settings is twelve tabs in one row**, in no order a person
  would guess.

### Simple

- **F16 · seen · A finished part is right as it is**: the verdict, Save STEP,
  the part, Ask for a change. Nothing to move.
- **F17 · seen · The cleanup page in Simple still shows fifteen controls at
  one weight.** What nearly everyone wants is two buttons in a row: Tidy it
  up, then Make the mesh. They stand in the side column, the same size as
  everything else.

## What the reference programs do, and what is taken from each

Read from their manuals and help pages; only the layout and the way of
working are taken, never code or pictures.

| Program | What it does | Taken |
|---|---|---|
| **Revo Scan 6** | The edit tools are one strip at the foot of the 3D view, an icon with its name under it: Orbit, Rectangular, Polygon, Lasso, Select Connection, Clip, Invert Selection, Delete, Select Through, Smooth Brush, Undo, Redo (keys V, M, L, U, B, C, S). Under a selection tool the left button selects, Ctrl + drag turns the view, Shift + drag pans, the wheel zooms; Ctrl + Shift + a shape takes away from the selection; Del deletes, Esc lets go. Clip is a line dragged across the screen: what lies on its arrow's side is selected. The same strip works on a fused cloud and on a mesh, switched at its start. It has no plane that stands in 3D, no brush that selects, and its users ask for both, and for a way to take away from a selection that can be found. | Phase 1: the strip at the view's foot in the same order with the same keys, the left button selecting while Ctrl turns and Shift pans, the switch between points and mesh at its start, Clip. Kept from this app, since Revo Scan lacks them: the plane that stands in 3D, the brush with a size, every step undone at any time. |
| **QuickSurface 8** | One window. A ribbon across the top: a Main tab with the commonest tools in the order of the work (scan data, primitives, align, cross sections, surfacing, freeform, compare, export), then tabs of their own for scan data, construction, freeform, surfacing, CAD and analysis. On the left a tree of objects with a tick to show or hide each (meshes, primitives, sketches, surfaces, solids), and under it the history, the features in the order made. A tool opens as a small box over the view's top-left corner, ending in OK and Cancel (Create and stay, Preview). In the view: a cube top-right, the deviation's colour bar on the right edge, a tag saying the state ("Solid body"), a line of hint, and buttons that appear beside what was just picked (a sketch picked offers Extrude first). A feature is edited again by a double click; "Disable all next" rolls the history back. Order of work: select on the mesh, extract primitives, align, cut a section and sketch on it, extrude or revolve, trim, pattern, round, compare, export. | Studio's layout whole: the Main tab in the order of the work and the tabs after it, objects over history on the left, the tool's box over the view's corner, the colour bar, the state's tag, the hint, the buttons for what is picked, the double click, the rollback. |
| **Fusion** | Tabs of tools, a browser with eyes to show and hide, a timeline of features with a marker to roll back, a search of every command (S), a view cube, one dialog per tool with picks made in the view. | The command search, the view cube, picks made in the view, the marker that rolls the history back. |
| **FreeCAD** | Workbenches; a model tree where a feature is edited by a double click, suppressed or deleted from its menu; a task panel with OK and Cancel; a property table for what is picked. | Edit by double click, the tree's menu, the panel showing the properties of what is picked when no tool is open. |

## The design

### Three places, one job each

- **Simple** answers one question at a time and offers one main button.
  Nothing new is added to it but the view cube, the cutaway under "More
  tools", and the cleanup's two-step lead.
- **Engineer** is the workbench: the view beside one panel. It gains icons,
  the cube, the cutaway, the command search and "Open in Studio".
- **Studio** is the bench with everything on it, in a window of its own, for
  one part at a time. It has no level: whoever opens it wants the tools.

The two paths end in different editors, because they edit different things:

- **Cleanup path** → the cleanup page itself. What is edited is points and
  triangles; the tools are selection tools and a plane (phase 1).
- **STL to STEP path** → Studio. What is edited is a feature tree; the tools
  are CAD tools (phase 2).

### The cleanup page

```
┌ view ──────────────────────────────────────────────┐┌ panel ─────────────┐
│ Colour by ▾  Compare ▾  Show ▾  Side by side   cube ││ Tidy│Align│Mesh│Files│
│                                                    ││                    │
│                                                    ││  the stage's own   │
│                    the scan                        ││  controls          │
│                                                    ││                    │
│                                                    │├────────────────────┤
│          12,340 points selected · 31 × 12 × 4 mm   ││ Steps      ↶  ↷    │
│ ┌────────────────────────────────────────────────┐ ││ 1 …                │
│ │Points▾│Turn Rect Polygon Lasso Piece Clip Plane│ ││ 2 …                │
│ │       │Invert Delete Keep Through│Smooth│↶ ↷   │ ││                    │
│ └────────────────────────────────────────────────┘ ││                    │
│ Ctrl + drag turns · Shift + drag moves · Del deletes · Esc lets go       │
└────────────────────────────────────────────────────┘└────────────────────┘
```

- **One strip at the view's foot, as Revo Scan 6 has it**: each tool an icon
  with its name under it, in Revo Scan's order: Turn, Rectangle, Polygon,
  Lasso, Piece (its Select Connection), Clip (a line across the view), then
  this app's Plane; Invert, Delete, Keep only, Through; the Smooth brush
  when the mesh is edited; Undo, Redo. Engineer adds the Brush that selects,
  Item, Grow and Shrink. The strip begins with what the tools act on:
  **Points** or **Mesh**.
- **The left button selects, the view still moves**, as in Revo Scan: under
  a selection tool Ctrl + drag turns, Shift + drag pans, the wheel zooms, and
  the middle and right buttons move the view by the mouse style chosen in
  Settings. Each shape drawn adds to the selection; Ctrl + Shift + a shape
  (or Alt) takes away; Esc lets it go. A line under the view says these
  keys, as Revo Scan's status line does.
- **The keys are Revo Scan's**: V, M, L, U, B (Piece), C (Clip), S (Smooth
  brush), Del or Backspace, Esc, Ctrl + A, Ctrl + Shift + I, Ctrl + Shift + T,
  Ctrl + Z and Y, Ctrl + D for the whole scan in view. This app's own: K the
  plane, N the brush that selects, I Item, [ and ] the brush's size.
- **How much is selected** stands over the strip while something is.
- **The plane** stands in 3D, which Revo Scan's Clip does not: set by three
  clicked points, by fitting it to the selection, through three markers,
  from a P3 file, or square to X, Y or Z; its handle always reachable; it
  hides the mesh as well as the points; "Select what it hides" and "Delete
  what it hides". Its controls are a small box in the view.
- **With Mesh chosen** the tools select triangles and Delete adds a mesh
  step; the Smooth brush has a size and a strength.
- **The panel** shows one stage at a time (Tidy, Align when there are two
  scans or more, Mesh, Files), the steps and Undo always under it, and
  scrolls on its own: the view keeps the window's height. In Engineer its
  width is dragged, as the part's panel is.
- **In Simple** the panel leads with one sentence and one button per stage:
  Tidy it up, then Make the mesh, then Download the mesh or Send to Scan to
  CAD; the strip shows Turn, Rectangle, Lasso, Piece, Clip, Plane, Invert,
  Delete, Undo and Redo.

### Studio

```
┌───────────────────────────────────────────────────────────────────────┐
│ fulcrum.stl · Studio   ↶ ↷   Search tools (Ctrl+K)   Discard  Update the part │
├───────────────────────────────────────────────────────────────────────┤
│ Main  Scan  Reference  Sketch  Solid  Modify  Surface  Inspect  All tools │
│ ┌Reference────┐┌Sketch───────────┐┌Solid──────────┐┌Modify─┐┌Check─┐   │
│ │Plane Cylinder││New  From the cut ││Extrude Revolve ││Round  ││Fit   │   │
├────────────┬──────────────────────────────────────────────────────────┤
│ Objects    │ ┌ Extrude ─────────┐              Solid body        cube  │
│ ☑ Scan     │ │ Sketch   [Pick]  │                                  ┃   │
│ ☑ Reference│ │ Distance 10 mm   │                                  ┃ + │
│ ☑ Sketches │ │ ○ Add  ○ Cut     │           3D view                ┃   │
│ ☑ Bodies   │ │ Preview Cancel OK│                                  ┃ 0 │
│ Parameters │ └──────────────────┘                                  ┃   │
├────────────┤                              ┌ picked: Sketch 2 ───┐  ┃ − │
│ History    │                              │ Extrude Revolve Edit │      │
│ 1 Sketch 1 │                              └──────────────────────┘      │
│ 2 Extrude 1│   Faces · Deviation · Scan                                 │
│ 3 Round 1  │                                                            │
│ ┄ rolled back ┄                                                         │
│ 4 Hole 2   │                    Click a sketch, or pick one in the tree │
├────────────┴──────────────────────────────────────────────────────────┤
│ 98.3 % within ±0.1 mm (was 98.1 %) · face 12, flat, 41 mm² · mm        │
└───────────────────────────────────────────────────────────────────────┘
```

- **The ribbon** has a Main tab first, as QuickSurface has: the dozen tools
  most parts need, in the order of the work (reference geometry, a sketch
  from the scan's cut, extrude, revolve, round, the fit against the scan),
  then a tab for each kind of tool.
- **On the left, Objects over History.** Objects: the scan, reference
  geometry, sketches, bodies, each with a tick to show or hide it, and the
  parameters. History: the features in the order made, each with its state;
  a double click edits one; its menu renames, suppresses, deletes, moves it
  or rolls the history back to it; what is rolled back is grey and slanted.
- **A tool opens as a box over the view's top-left corner**, as
  QuickSurface's do: its fields, then Preview where it has one, Cancel and
  OK. It can be dragged aside, and scrolls when it is long.
- **In the view**: the cube top-right, the deviation's colour bar down the
  right edge while those colours show, a tag saying the state (a solid
  body, or not), a line of hint for the open tool, and **buttons for what is
  picked**: a sketch offers Extrude, Revolve, Edit; a face Sketch on it,
  Move, Delete; an edge Round, Chamfer; a feature Edit, Suppress, Delete.
- **The line at the foot**: the fit against the scan, what is picked and
  its numbers, the engine's state.

**How a tool is used.** Click it (or find it with Ctrl+K): its options open
in its box over the view. A field that needs something from the part has a Pick button:
click a face, a place near an edge, or a point on the scan in the view. OK
runs it; the part rebuilds, the view and the fit against the scan are
brought up to date, and the feature joins the history. A
feature is edited again by a double click on it. Undo and Redo are the
engine's own. Nothing reaches the part's files until **Update the part**:
then it is measured and exported as any change is, and kept as a version to
go back from.

**Where the tools come from.** Three sources, one mechanism:

1. A feature of any kind: the engine says what fields the kind takes
   (`reverse_feature_schema`), the panel draws the form from that, OK is
   `reverse_feature_add`, and an edit is `reverse_feature_update`.
2. Any other tool: the form is drawn from the tool's own schema, as the
   engine lists it.
3. The ribbon is a list (`studio/commands.js`) that names a tool or a kind,
   gives it a plain name, an icon, a tab and a group, and may hide or preset
   fields. A tool not in the list is still under **All tools** and in the
   search, so a newer engine's tools appear without a change to the app.

**The ribbon.**

| Tab | Group | Tools (engine tool or feature kind) |
|---|---|---|
| Main | in the order of the work | Fit a plane · Fit a cylinder · Sketch from the scan's cut · New sketch · Extrude · Revolve · Hole · Pattern · Mirror · Round · Chamfer · Fit against the scan · Check the body |
| Scan | Read | Check the scan `scan_qa` · Inspect the mesh `mesh_inspect` · Find faults `mesh_doctor` · Thickness `thickness_measure` |
| | Find | Flat regions `scan_segment` · Curvature `scan_curvature` · Outline `scan_outline` · Heights `scan_heightmap` · Repeats round an axis `scan_pattern` · Draft `scan_draft` · Gears `scan_gear` · Thread `reverse_thread_read` · Tube centreline `reverse_scan_tube_trace` |
| Reference | Fit to the scan | Plane · Cylinder · Cone · Sphere · Circle · Line · Point `element_fit` · Curved patch `scan_fit_surface` |
| | Make | Construct `element_construct` · Dimension `dimension_add` |
| Sketch | New | Sketch on a plane (kind `sketch`) · Sketch from the scan's cut `reverse_section_outline` + `reverse_section_fit` · Slices at several heights `reverse_section_stack` |
| | Change | Edit the sketch (the sketch editor) · What its pieces nearly are `reverse_sketch_candidates` |
| Solid | Create | Extrude · Revolve · Sweep · Loft · Hole · Thread · Gear · Sheet |
| | Repeat | Pattern · Mirror |
| | Bring in | Import a STEP `reverse_import_step` (kind `import`) |
| Modify | Edges and walls | Round (kind `fillet`) · Chamfer · Shell · Draft · Thicken · Offset the body |
| | Faces and bodies | Move a face · Delete a face · Move the body · Boolean · Split · Cut by a plane · Trim |
| Surface | Free shapes | Freeform body `reverse_freeform_body` · Patch network `reverse_network_auto`, `_create`, `_edit` · Surface · Extract · Wrap |
| Inspect | Against the scan | Fit `reverse_body_compare` · Volume error `reverse_body_volume_compare` · Review `reverse_body_review` · Read the rounds `reverse_body_fillet_read` · Try a round's sizes `reverse_body_fillet_try` · Fit a feature again `reverse_feature_refit` |
| | The body | Check `reverse_body_check` · Cut at a plane `reverse_body_section` · Measure `reverse_body_probe` · Clearance `reverse_body_clearance` · Cutaway (the view's) |
| All tools | by group | Every tool the engine lists, but those that open or replace the session. |

Tools that change the scan itself (the `mesh_*` tools, `align_*`,
`scan_scale`) are under All tools only, with a line saying that they change
what the part is measured against in this session.

**The server's side** (`server/src/studio.js`, routes in `service.js`):

| Route | Does |
|---|---|
| `GET /api/jobs/:id/studio` | `{ open, state }`: whether this part is open in Studio, and its state. |
| `POST /api/jobs/:id/studio` `{ action }` | `open` (holds the engine, loads the part's project, marks the history) · `beat` (the window is still there) · `undo` · `redo` · `reset` (back to the part as opened) · `stop` (the call under way) · `keep` (saved, measured and exported as a change, as "Edit in Banana Scan" does) · `discard`. |
| `GET /api/jobs/:id/studio/tools` | The engine's tools as Studio may call them: name, group, description, schema, whether it changes the part. |
| `POST /api/jobs/:id/studio/call` `{ tool, args }` | One tool run, its paths confined to the job (`confineCall`), one at a time: `{ ok, json, text, images, error, state }`. |
| `POST /api/jobs/:id/studio/shape` | The part as it stands, built and read: `{ seq, solid, faces, colours, fit }`; its files at `GET …/studio/shape/:seq/(stl\|faces\|scan\|reference)`. |

`state` is `{ seq, changed, canUndo, canRedo, building, features, rollback,
parameters, elements, bodies, tree, fit, did }`. While a part is open in
Studio no job starts and no other part is opened live or in Banana Scan; the
main window says so on that part, with a button to the Studio window. A
Studio window that has gone without a word for three minutes (closed, or the
computer slept) has its session saved beside the part
(`studio-autosave.bananascan`) and the engine let go; opening Studio on that
part again offers to pick it up.

## The items

Each: level (S Simple, E Engineer, both, or Studio) · size (S, M, L) ·
priority (P1 gets in the way, P2 clutter or missing, P3 polish).

### Phase 0 · Pieces every view shares

- **W1 · both · S · P2 · One set of icons.** `public/icons.js`: `icon(name)`
  gives an inline SVG (24 grid, 1.6 stroke, `currentColor`), one drawing
  style for the cleanup's tools, the 3D tools and Studio's ribbon.
- **W2 · both · M · P2 · A view cube** (`public/viewcube.js`): a small cube in
  the view's corner that turns with the part; a click on a face gives that
  standard view, a drag on it turns the part, a dot beside it the home view.
  In the part's view at both levels, in the cleanup's view and in Studio. The
  four view buttons of Engineer go.
- **W3 · both · M · P2 · A cutaway** in the part's view: the part, its faces
  and the scan cut by a plane square to X, Y or Z, moved by a slider, flipped
  by a button. Engineer: under Show; Simple: under More tools; Studio:
  Inspect.

### Phase 1 · The cleanup page: select and delete as a scanner program does

- **W5 · both · M · P1 · The view moves under every tool** (F1, F2, F3). The
  drawing canvas takes the left button only; the wheel and the other buttons
  go to the view, by the mouse style chosen in Settings; Ctrl + drag turns
  and Shift + drag pans, as in Revo Scan; the plane's handle is reached
  under any tool.
- **W6 · both · S · P1 · Selecting as Revo Scan does.** Each shape adds to the
  selection, Ctrl + Shift (or Alt) takes away, Esc lets go; the keys V, M, L,
  U, B, C, S, Ctrl + D as there, this app's own beside them (K, N, I, [ ]);
  the keys said in a line under the view, in the tooltips and in Help ›
  Keyboard. Clip shows by an arrow which side it takes.
- **W7 · both · M · P1 · The strip at the view's foot** (F6): icons with their
  names under them, in Revo Scan's order, Simple's ten and Engineer's all;
  Points or Mesh at its start; Through at both levels; the brushes' size by
  a slider and by [ and ].
- **W8 · both · S · P1 · The selection's actions on the strip** (F7): Invert,
  Delete, Keep only beside the tools, Grow and Shrink in Engineer; the count
  and size over the strip; Undo and Redo on it as well as in the panel.
- **W9 · both · M · P1 · The plane, for everyone** (F9): set by three clicked
  points, fitted to the selection, through three markers, from a P3 file,
  square to X, Y or Z; Flip; "Hide what is behind it" hides the mesh too;
  "Select what it hides"; "Delete what it hides". Its controls in a small
  box in the view, not a row above it.
- **W10 · both · S · P1 · A selection takes only what is shown** (F5): the
  scans switched off and what the plane hides are left out of it, on the
  server, so a step replays the same.
- **W11 · both · L · P1 · The mesh's triangles selected and deleted** (F4).
  With the mesh shown, the same tools select triangles, lit on the mesh;
  Delete adds a mesh step that keeps the shape drawn and finds the triangles
  when it runs; the hole it leaves is left open or filled, by a tick. The
  plane cuts the mesh where it stands, closed or left open.
- **W12 · both · S · P2 · The view's own choices in one bar** over its top
  edge: Colour by, Compare, Show, Mesh in, Side by side, the cube.
- **W13 · both · M · P1 · The panel in stages** (F8, F17): Tidy, Align, Mesh,
  Files, one at a time, the steps and Undo always under them; the panel
  scrolls on its own and the view fills the window's height; in Engineer the
  panel's width is dragged. Simple leads each stage with one sentence and
  one button.
- **W14 · both · S · P2 · Keys and levels put right** (F9): a key works only
  where its tool is shown; I and K listed; a switch to Simple puts an
  engineer's tool away.

### Phase 2 · Studio

- **W16 · Studio · L · P1 · The session on the server**: `studio.js` and its
  routes, as the table above; holds the engine against jobs, the live view,
  Banana Scan's window and engine updates; calls one at a time; a lost page
  reloaded; the autosave of a window gone quiet.
- **W17 · Studio · S · P1 · The window opened**: in the desktop app a window
  of its own per part (`open-studio`), in a browser a new tab
  (`/studio.html#job=…`); documented in `docs/api/http.md`.
- **W18 · Studio · L · P1 · The window's shell**: head, ribbon in tabs and
  groups with Main first, Objects over History on the left, the view, the
  tool's box over the view's corner, the line at the foot; the left
  column's width dragged and kept; light and dark as the app. Where a tab is
  wider than the window its last groups are one button each, their tools in
  its menu, and open out again with room (`studio/ribbonfold.js`, 25 December;
  Solid had grown past 1280 px).
- **W19 · Studio · M · P1 · The view**: the part by its faces, by its
  deviation, the scan; cube and cutaway; picks of a face, of an edge by a
  point near it, of a point on the scan, of a fitted element.
- **W20 · Studio · M · P1 · Objects**: the scan, reference geometry,
  sketches, bodies, each with a tick to show or hide it and a menu (rename,
  delete, where the engine allows); the parameters.
- **W21 · Studio · L · P1 · The tool's box, and the form drawn from a
  schema**: numbers with their unit and with expressions, choices, switches,
  lists, either-or fields; Pick buttons for a face, an edge, a plane, a
  point, a body, a sketch; Preview where the tool has one, Cancel, OK, and
  "OK and again" for tools used several times running (a fitted plane, a
  hole); a refusal shown in the box in the engine's words. The buttons for
  what is picked (a sketch: Extrude, Revolve, Edit; a face; an edge; a
  feature).
- **W22 · Studio · M · P1 · The ribbon's tools**, as the table above.
- **W23 · Studio · M · P1 · Every engine tool**: the All tools tab and the
  search (Ctrl+K, and S as in Fusion); an answer shown as a table where it
  is one, its pictures shown, the rest as it came.
- **W24 · Studio · M · P1 · History**: the features in the order made, their
  state said (failed in red, suppressed dimmed, rolled back grey and
  slanted); a double click edits; a menu on each: Edit, Rename, Suppress,
  Delete, Move up or down, Roll back to here, and Bring all back.
- **W25 · Studio · M · P1 · After every change**: the rebuild waited for, the
  view and the fit brought up to date ("98.1 % → 98.3 % within ±0.1 mm"),
  a feature that no longer builds named.
- **W26 · Studio · M · P1 · Update the part, Discard, Back to as opened**: the
  change kept as a version with what was done listed; the main window says
  which part is open in Studio, and shows the new version after.
- **W27 · Studio · L · P2 · The sketch editor in Studio**: the editor the
  Features tab has, solving each step in the Studio session.
- **W28 · Studio · M · P2 · A sketch from the scan's cut**: a plane and a
  height, the scan cut there, lines and arcs fitted, a sketch made of them.
- **W29 · Studio · S · P2 · Parameters**: a table to add, rename, set and
  remove them.

### Phase 3 · The main window

- **W30 · both · S · P1 · The door to Studio**: Engineer, a button in the
  tools' Edit group and in the part's head; Simple, "Edit in Studio…" under
  ⋯; a banner on the part while it is open there.
- **W31 · both · S · P2 · Icons on the 3D tools** (F12), the words kept
  beside them.
- **W32 · both · M · P2 · A search of commands** (F14): Ctrl+K anywhere in the
  main window: New scan, Save, each tool, each Settings pane, Help's
  entries, the parts by name.
- **W33 · both · M · P2 · Settings in groups** (F15): the panes listed down
  the left under four headings (AI, Scans, Output, This app), with a field
  to find a setting by its words.
- **W36 · both · S · P3 · Undo of the last change** from the main window:
  Ctrl+Z, when no field has the keyboard, offers the version before.

### Phase 4 · Words and proof

- **W38 · both · M · P1 · Nine languages** for every new text; the extractor
  reads `studio.html` and `studio/`.
- **W39 · both · M · P1 · Tests**: the Studio session with a stand-in engine;
  the form's model; selection of triangles and "only what is shown"; the page
  tests widened to `studio.html` and `studio/`.
- **W40 · both · S · P2 · The guide, Help › Keyboard, What's new, the
  changelog** say what is new.

### Phase 5 · After the first build: a review of every open plan (23 December)

Every open plan was read again (this one, `CLEANUP.md`, `CAPTURE.md`,
`GPU.md`, `SCANRULER-0.15.md`, `ROADMAP.md`, `PLAN.md`, both audits) and
each idea below checked against the code at `3f9f260`, so that nothing here
is in the app already. What belongs to the window is here. What is a new
function is in the plan that owns it: `ROADMAP.md` (A9, B7, B8, D8, D9),
`CLEANUP.md` phase 8 (K80 to K94), `GPU.md` phase 4 (GP26, GP27),
`SCANRULER-0.15.md` (SR14).

The rule each was held to: Simple gets one more answer or one more button,
never one more question; Engineer gets the tool beside the view; Studio gets
it on the bench. Nothing is taken out.

*What the first build left.*

- **W41 · Studio · M · P1 · Every tool of the ribbon seen to work.** Of the
  ribbon's seventy, eight were refused by the engine on the test part with no
  success seen (sphere fit, sweep, shell, delete a face, split, surface,
  thicken, freeform) and four were only opened. A button that never works is
  worse than none. A small made-up part for each (a ball, a bent tube, a
  block to shell), each tool run through to OK with the engine, in the
  engine's test job. A tool the engine cannot run on a finished part comes
  off the ribbon, or says why before its box opens. *Done when:* each of the
  seventy has a success on record or a reason on the page.
- **W42 · both · M · P1 · Selecting on a mesh of millions of triangles**
  (W11's "not tried"). The triangles under a shape are found on the page's
  own thread, the highlight is a second mesh built again at every change,
  and the brush's ray tries every triangle (`clean/workspace.js`). The
  largest tried was 85,732 triangles; Revo Scan's own meshes run to 4.4
  million. The search goes to a worker, the brush's ray through a tree of
  the triangles, and the highlight becomes a colour on each triangle. *Done
  when:* on the 4.4 million triangle Revo mesh a lasso lights in under a
  second and the view keeps 30 frames a second under the brush, the figures
  in `docs/cleanup-measurements.md`. If a worker is not enough, `GPU.md`
  GP26 is the card's way.
- **W43 · both · M · P2 · The cut, capped and dragged** (W3's leftover,
  F13). The cut face is filled and hatched, so a solid reads as a solid and
  a wall's thickness can be seen; the scan's own cut is a line on it. A
  handle in the view drags the plane (the slider stays). Engineer and
  Studio: the plane set on a face clicked, at any angle. The cut is kept
  with the part while the app runs, not dropped when another part is shown.
- **W68 · E, Studio · S · P1 · A step that never comes back** (found while
  W27 was built). A step in the main window's sketch editor is one engine
  call (`reverse_sketch_edit`) in the live session. Seen: three times, each
  on an engine just started, the call never answered; the editor stayed
  busy, and stopping and starting the engine did not free it. Not seen again
  in seventeen later tries, eight of them on an engine just started, and
  never in Studio, which makes the same call. Read in the code: the
  session's steps run one after another and `stop` waits for them
  (`live.js`), so one call that never settles holds everything behind it;
  the only limit is the engine's own, five minutes without progress. First
  the cause: the engine's log and the call kept when a step passes its
  limit, and the same starts played on the commit before W27 (`622f6b7`) to
  see whether the hang is older than it. Then, whatever the cause: a step
  with no answer inside a limit of its own is given up, the line behind it
  freed, and the editor says so with its steps kept, to try again; Studio's
  editor the same. P1 though it is rare: when it happens, only closing the
  app ends it. *Done when:* a call made to hang in a test frees the editor
  inside the limit, stopping the engine ends the session whatever is
  pending, and the cause is named or the hang shown to be older than W27.
- **W69 · both · S · P2 · The cleanup page: what the first build did not
  try.** Built, and covered by tests, but never run by hand in the app: the
  plane set through three markers, and from a scanner's marker file (P3;
  `testdata/revo` has them); Item, Grow and Shrink; the right button under
  each of the mouse styles while a selecting tool is held; the mesh cut
  along the plane, which only the agent that built it ran. Two things the
  build of W11 reported and nobody has looked at since: the flat face the
  engine closes a cut with (`mesh_cut`, `cap`) can leave triangles of no
  area; and a kept preset does not hold the mesh's delete, keep and cut. A
  preset holds no selection by design (`cleanpresets.js`), but a cut along
  a plane is not one, and whether the page says what was left out when the
  preset is kept was not looked at. Each is run in the app on a Revo scan
  with its markers. What fails is mended, or becomes an item; the cut's cap
  is read with "Inspect the mesh" and mended if it shows; a preset either
  holds the plane's cut or the page says it does not. *Done when:* each has
  its line in "Where it stands" saying seen, and on which scan.
- **W70 · Studio · S · P2 · Sketching in Studio: what the build of W27 and
  W28 did not try.** Seen in the app: a sketch opened from the ribbon and
  from History, lines, a rectangle, an arc, a relation by its button, Cancel
  and Done, a cut square to Z fitted and made, "Update the part" after an
  edit. Not seen: the Curve tool; a cut on a fitted plane (the fulcrum has
  none: one is fitted first); the editor opened from a sketch's menu under
  Objects and from the bar of a picked sketch; a new sketch taken all the
  way to a solid (drawn, Done, Extrude, OK, "Update the part"); Studio's
  window closed, or gone quiet, while the editor is open, the later
  features being held back by the rollback bar at that moment: what the
  saved session is like when it is picked up; the dark theme; a small
  window (1100 × 700). *Done when:* each is run on the fulcrum and noted in
  "Where it stands"; a fault found is mended or becomes an item.
- **W71 · both · S · P2 · The desktop app: what was not tried.** Studio's
  window was tried in the desktop app run from the sources, before
  sketching was in it. Not tried: the app as the installer builds it
  (`npm run dist:win`), where the page's files come out of the package;
  the sketch editor in Studio's desktop window, which the page's tests
  reach in a browser only; a click on the menu's "Search commands…" itself,
  of which only what it calls on the page was run. *Done when:* each is done
  once in a built app on a profile of its own, and "What's new" is seen to
  show the new entries once the version is raised.

Also open from the first build: the nine other languages (W38, set aside: the
texts added since the first pass, and a second read of it). The ribbon's
tools, a mesh of millions of triangles and the cut's cap, open then too, are
built (W41, W42, W43).

*Simple: the next thing to do.*

- **W44 · both · M · P1 · What to do next, in one line with one button.** A
  result that reads "Close match" or "Needs a look" says where it differs
  and stops there. The page already knows most of what helps, each in its
  own place: a side that was not scanned, a part built with no AI model
  while one is set up, angles that are off, a part that may be in inches, a
  face that reads noisy. Under the sentence, one of them is chosen and
  offered as the one button: "Add a scan of the underside" (`ROADMAP.md`
  B8), "Improve with an AI model", "Check the axes and build again", "Read
  it as inches", or "Show me where" (W45). The others fold under "Other
  things to try"; Engineer shows them all. *Done when:* on the bench's eight
  parts and on five real jobs that ended short, the button offered is the
  one you would have pressed.
- **W45 · both · M · P1 · The worst places, one click each.** The places
  over tolerance are numbered and listed in the PDF alone. In the page:
  Simple's "Show me where" turns the view to the worst place and says it in
  plain words ("material missing, 0.4 mm deep, on the top face"), with Next.
  Engineer has the list under Deviation with the PDF's own numbers; a click
  turns the view; "Ask for a change here" and "A hint here" start from the
  place. In Studio the Review tool's places are clicked the same way, and
  the fit at the window's foot opens the list. One list on the server
  (`inspection.js` has it), so the page and the PDF never disagree.
- **W46 · both · S · P2 · About how long.** A run shows the time so far and
  the cost to come, not the time to come. Before a run and under its steps:
  "about 6 minutes", from the clocks of past runs by the same route and
  model (`result.clock`), scaled by the scan's size. Said as "about"; not
  said at all until three runs are known.
- **W47 · both · S · P2 · The part's size, seen.** No 3D view gives a sense
  of size. A scale bar that follows the zoom in every view (the part's, the
  scan looked at before a run, the cleanup's, Studio's), and the part's box
  beside its name ("110.7 × 42 × 30 mm"). A scan read in the wrong units is
  then seen at a glance, at both levels.
- **W72 · both · M · P3 · A first look round, three steps for each path**
  (was "other things" 4, left out by the review; added at the owner's word,
  23 December). A first start today is the setup (the engine's consent, the
  AI model), then an empty list with "New scan" and "Try it with a sample
  part"; the guide under Help explains the rest to whoever opens it. Nothing
  points at the window itself. Once, when the first part of a path is shown:
  three small notes, each beside the thing it names, with Next, Back and
  Skip. Scan to CAD: the sentence that says how well the part matches and
  what the colours mean; Save STEP and "More files"; "Ask for a change" and,
  in Engineer, the Edit tools and Studio. Clean a scan: the panel's stages;
  the strip of selecting tools and Delete; "Send to Scan to CAD". The sample
  part and W44's one button stay as they are: the notes say where things
  are, those say what to do. Each note is one sentence of a guide topic,
  with "More" opening the topic (W59). Never over a run, a question or the
  setup. Seen once is kept with the settings, a path each, and "Show me
  round" under Help plays it again. *Done when:* a first start with the
  sample part shows Scan to CAD's three notes once, Skip ends them for
  good, and Help plays them again.

*Engineer: the workbench.*

- **W48 · E · S · P2 · Suppress, delete and roll back under Features**
  (was "other things" 1). The menu Studio's History has, on the Features
  tab's rows: Suppress, Delete, Roll back to here. Tried live as the tab's
  other edits are, kept with "Update the part".
- **W49 · both · M · P2 · A right-click menu in every view** (was 2). On
  the part: Fit, the six views, Measure from here, A hint here, Ask about
  this place, Copy this point. In Studio also what the picked thing offers,
  and "The last tool again". Only on a click that did not drag, since the
  right button moves the view in two of the mouse styles. On a part in the
  list: the ⋯ menu's entries.
- **W50 · both · M · P2 · Undo for each thing done by hand.** Ctrl + Z goes
  back a version of the part, and the brush, the faces and the sketch
  editor have their own undo. A hint placed, a measurement, the Prepare box
  and an edit under Features have none (remove, Clear, or Discard all).
  Ctrl + Z takes back the last thing done in the tool that is open, Ctrl + Y
  puts it back; and a part taken back a version offers "Forward again".
- **W51 · E, Studio · S · P2 · A flat view.** The camera is always in
  perspective, so parallel edges do not look parallel and the cube's six
  views are not a drawing's views. Under Show: Perspective or Flat
  (orthographic), kept as a setting; Studio the same.
- **W52 · both · M · P2 · Inches shown.** A scan can be read in inches, and
  the STL written in them, but every number on the screen is millimetres.
  One choice in Settings: sizes shown in mm or in inches. Measurements, the
  features' numbers, the report, the PDF and the drawing (`ROADMAP.md` D8)
  follow it, a typed number is taken in the unit shown, and the model
  itself stays as it is. *Done when:* a part from an inch scan shows its
  Ø6.35 hole as 0.2500, and a number typed in inches builds the same part
  as its millimetres.
- **W53 · E · S · P2 · A part's own fields.** A part number, a revision, a
  customer and a note, beside the description, material and process New
  scan already asks for, none of which is printed anywhere today. All of
  them in the report's head, the inspection PDF, the CSV of several parts
  and the drawing's title block, and found by the list's search.
- **W54 · E · M · P2 · Edits not yet sent are kept.** The sketch editor's
  steps and the edits under Features live in the page's memory: a reload or
  a crash loses them. They are kept beside the part as Studio's session is,
  and offered again when the part is next opened.
- **W55 · both · S · P2 · The window as it was left.** The main window opens
  at 1360 × 900 and Studio at 1400 × 900, wherever they were, and the first
  part in the list is shown. Kept: each window's size, place and screen, and
  the part last shown.
- **W56 · both · S · P2 · The list as pictures, and a picture for a
  cleanup** (was 8 and 9). A switch on the list between rows and a grid of
  pictures. A cleanup shows initials today, since only a CAD run writes a
  picture: it gets one from the drawing the AI's pictures already use
  (`cloud/pictures.js`). A small part is framed to fill its picture.
- **W57 · E · M · P3 · Two parts in two live views** (was 5). Versions and
  "Compare with another run" show pictures and a table. Two views side by
  side that turn as one, or one part over the other with a line to drag
  between them.
- **W58 · both · M · P3 · Parts in groups.** The list has a search, a filter
  by state and a sort; a shop with a few hundred parts has nothing else. A
  group per customer or assembly, scans dropped together offered as one
  group, a pin to keep a part at the top. The folders on disk do not move.
- **W59 · both · S · P3 · Help where the tool is.** A "?" on each open
  tool's strip, and on a Studio tool's box, opens its topic of the guide;
  the guide gets a field to search it.

*Studio.*

- **W60 · Studio · L · P1 · Studio on a scan with no part yet** (was 6; the
  audit of 30 November, G2: hands-on modelling for what the automation gets
  wrong). A third route beside the AI model and the built-in one: "Model it
  by hand". The scan is prepared as for any run (repaired, squared, its
  tolerance set) and Studio opens on it with an empty history, the person in
  the AI model's place. "Update the part" ends it in the same checks, review
  and files as any run. It is the route an outside agent takes today, so the
  server's side is there. Changes decision 3.
- **W61 · Studio · L · P2 · Ask in words, in Studio.** The main window's
  "Ask for a change" cannot be used while a part is open in Studio. The same
  box in Studio's head: the AI model works in the Studio session, and each
  thing it does is a line in History to edit, suppress or undo, with the fit
  said after. Nothing is kept until "Update the part"; the spend limit of a
  change applies. Your own agent joins the same way over MCP, and is
  watched. The automation gets most of a part right; this lets the person
  fix the rest by hand and hand one step back in words.
- **W62 · Studio · M · P2 · A handle in the view for a tool's main number.**
  Every number is typed in the tool's box. An arrow on an extrude's end, an
  arc on a revolve's angle, a dot on a round: dragged, the preview follows
  and the box shows the number; typed, the handle follows. *Done when:* an
  extrude's distance is set by dragging on the bracket, each step previewed
  in under half a second.
- **W63 · Studio · S · P2 · Keys for the commonest tools, and the last tool
  again.** Studio has keys for the view and the history, none for a tool.
  Fusion's letters where this window has not used them (E Extrude, H Hole,
  I Measure, M Move a face); Round is Shift + F, since F fits the view.
  Enter with no tool open opens the last tool again. "Last used" in the
  search counts tools opened from the ribbon too. All in the keys' list and
  the tooltips.

*Sketching.*

- **W67 · E, Studio · M · P1 · The scan shown under the sketch.** Asked
  for by the user on 23 December: "for when a person wants to edit a slice
  of the part as a sketch have an option for the original mesh is shown so
  that the person can align or reference the pointcloud/mesh when editing
  the sketch." The sketch editor, in the main window and in Studio, draws
  the sketch on a sheet that nothing shows through. Of the scan it has one
  line: the cut at "Cut at … mm", coloured by how near the sketch lies. A
  bore a few millimetres under the sheet, an edge beside it, the shape the
  slice belongs to: none is seen.
  - **Show: the cut, or the scan.** Beside "Cut at" in the editor's bar.
    "The scan" draws the scan itself under the sketch, seen square to the
    sheet: its triangles shaded where it is a mesh, its points where it is
    a cloud. It moves and zooms with the sheet, so a millimetre of the scan
    is a millimetre of the sketch. The cut's line stays on top of it.
  - **How much of it.** All of it, or only what lies within so many
    millimetres of the sheet, so that the far side of the part does not sit
    under the sketch; what is nearer the sheet is drawn stronger. A slider
    for how strongly it shows at all.
  - **Turned to look.** With the scan shown, the middle button (by the mouse
    style chosen) tilts the sheet and the scan together, to see where the
    slice sits in the part; F lays it square again. In Studio the sheet goes
    see-through over Studio's own view instead, which has the scan already.
  - **A place taken from the scan.** A click on the scan shown, with "Take
    a point" held, puts a construction point there on the sheet, for the
    sketch's pieces to be joined to or measured from. "Put it where the
    scan's cut lies" stays as it is for a piece.
  - The choice is kept as a setting. Off, the editor is as it is today.
  - What is drawn is the scan the part is measured against, in the part's
    axes: both windows have it already (the points the 3D view shows,
    Studio's `shape/…/scan`), so no new reading of the file is needed for
    points; the shaded mesh needs the prepared scan's triangles sent.

  *Done when:* on the fulcrum, a bore that lies under the sheet and is not
  in the cut is seen, a circle drawn over it by eye and then given its
  size reads the bore's diameter within the tolerance; the scan and the
  sketch stay together to a pixel through a pan and a zoom; a drag of a
  piece keeps its frames with 250,000 points shown.

*Reach.*

- **W64 · both · M · P3 · Touch and pen** (was 3). What the check found:
  under a drawing tool the first finger draws, so two fingers may not turn
  or pinch; taking away from a selection needs a key; the sketch editor
  zooms by the wheel alone. Two fingers always move the view, a "Take away"
  switch on the strip, a pinch in the sketch editor, the pen's eraser end
  taking away.
- **W66 · both · S · P3 · High contrast, and a real screen reader.**
  Windows' contrast themes (`forced-colors`) have no rules here. The ribbon,
  the strip and the tool's box read through by a real screen reader, which
  `PLAN.md` UX-10 left open for the main window too.

**The order** (as it was built; all of it is in but W38 and W71's built app.
What is left of this plan is ordered in `FEATURES.md`). W41, W42 and W68 first: they are faults in what is built, or
may be; W67 with them, asked for by name. W69 to W71 beside them, an hour or
two each, since what they find may add to the faults. Then W45 and W44,
which Simple gains most from, and W60. The P2s as wanted, the small ones
(W46, W47, W48, W51, W53, W55, W56, W63) a day or less each. W72 after W44
and W59, which it leans on.

### Phase 6 · What the second build left open or untried (23 December)

**Open (24 December):** W81 to W85 and W86's P3 file. **Done:** W73 to W80,
W86 but that file, W87 to W92, each with its row in the table, W92 under its
item.

Asked for by the user: every open or unproven point as a task. The table
"Where it stands" has each in its own row's words. **(Owner)** marks one that
waits for a decision or for something only the owner has.

*To mend.*

- **W73 · both · S · P2 · The view held still in Simple while a run goes.** *(Done.)*
  A run's steps come above the 3D view in Simple and in a stacked window and
  push it down by 140 to 190 px. At 900 px wide, Engineer's toolbar wraps
  onto a second row as a model comes (545 to 507 px).
- **W74 · Studio · S · P2 · A test for a step taken back.** *(Done.)* What a tool made
  and could not build is taken back and its box stays (`toolbox.js`
  `runTool`): seen in the app, with no test.
- **W75 · clean · S · P3 · The count under the view while the tools act on
  the mesh** *(Done.)* still gives the points. It gives the triangles.
- **W76 · clean · M · P3 · A change to the mesh without making every step
  again.** *(Done.)* One stroke of Smooth takes a second in the engine, and the whole
  wait is 1 to 3.4 minutes, because each step on the mesh is made anew.
- **W78 · Studio · M · P3 · A handle for the rest of the extrudes:** *(Done.)* one of a
  body's face, one up to something, and a coil's length (W62 has the others).
- **W89 · E, Studio · S · P3 · A rectangle started on a point** *(Done.)* is joined to
  it, as a line, an arc, a circle and a curve are (W59).
- **W79 · E · S · P3 · A heavily drafted part about 2° askew** *(Done.)* can be taken
  for one that stands square (W44).
- **W80 · both · S · P3 · More than 200 selections inside one another** *(Done.)* are
  refused, in plain words (W42).
- **W90 · both · A small whole gear named by the wrong pressure angle.** Built
  24 December (the table below).
- **W91 · both · Splines and short flats on gears.** Built 24 December (the
  table below). **Left, P3:** a fine serration (24 straight V teeth) is still
  read as a gear; a full-depth 30° gear is named by a module at 20° with a
  shift; internal splines, and a spline with a keyway or windows, are not
  built as splines; no real splined shaft was there to try. *Mended the same
  day:* a body turned at the teeth's root has nothing outside it to clear
  away; the engine refused the empty cut and the teeth were left to the
  profiles (a made-up shaft of ten straight teeth: 100 % within ±0.1 mm, 10
  angles off). That one refusal is now taken as its answer and the build goes
  on; any other still leaves the spline. On the engine the same shaft is built
  as 10 splines 4 mm wide, Ø24 × Ø30, 100 % within ±0.1 mm, no angle off, and
  a made-up gear of 18 teeth still reads as one, module 2.5, 20°.
- **W92 · both · S · P3 · Small ones, mended 24 December.** The
  report under a part is written in the unit and language set now, and the
  tolerance sentence no longer says "scan_qa". The engine changed an extrude pulled
  from a face and then refused with "There is no feature 0": it answers as for
  any extrude since `365280f`, and the way round it in `studio.js` is gone
  (tried: its height and what it does with the body changed, the base under it
  made lower). Known limit: when the base changes, a picked face is looked for
  within 10 % of the body's diagonal, then 40 %. A base shortened far therefore
  loses what was pulled from its top or rounded on it, and the answer names
  what is gone.

*To try.*

- **W81 · both · M · P1 · With a real AI model and a real agent (Owner:
  costs money).** Ask for a change in Studio (W61), a change in words refused
  or cut short by a freeze (W68), "Improve with an AI model" from Simple
  (W44), the model's own question at Cancel (W54). All ran with a made-up
  model and a scripted agent only.
- **W82 · both · M · P1 · In the built desktop app (Owner: a release goes
  with each installer).** W71's list, the freeze guard's reading inside the
  desktop app, a real drag of files, Undo after Delete, the tour, the
  notices.
- **W83 · both · S · P2 · By hand and by ear (Owner).** A finger and a pen on
  a real screen (W64), Narrator through one build, one cleanup and one change
  in Studio, and a real Windows contrast theme (W66).
- **W84 · both · S · P2 · The computer put to sleep in the middle of a
  build,** and woken again: the guard was tried with a made-up clock only.
- **W85 · both · M · P3 · On Linux and macOS (Owner: a Mac).** The freeze
  guard's reading on a live Chrome on Linux; on macOS it reads nothing yet
  (`ps -M` or `proc_pidinfo`), and the one menu bar that both windows share.
- **W86 · clean · S · P3 · A cloud past the worker's memory** *(Done but the P3
  file.)* (over 11.5
  million points with normals), its words seen; marker dots timed on a quiet
  machine (51 s by the clock on a busy one, 17 s of them work); a scanner's
  own P3 file (W69).
- **W87 · both · S · P3 · The papers printed:** *(Done.)* the report and the inspection
  PDF looked at as print, their new rows among it.

*Decided (Owner).*

- **W88 · both · The freeze.** Decided 24 December and built (the table below):
  a run goes on from its last save up to three times, with TurboFan off after
  the first freeze. Left as they are: the 11 minutes of patience where nothing
  can be read, and the report at the foot of this plan, which is not sent to
  Chromium.

## Other things worth doing, not in this plan

As first written. All nine are items now (phase 5, or `ROADMAP.md`).

1. **Suppress, delete and roll back from the Features tab** of the main
   window (they are in Studio; the tab could offer the two commonest).
   *Now W48.*
2. **A right-click menu in every view**: Fit, the views, Measure from here,
   a hint here, ask about this place. *Now W49.*
3. **Touch and pen** for the selection tools (a tablet beside the scanner).
   *Now W64.*
4. **A first-run tour** of three steps for each of the two paths. *Now W72,
   at the owner's word. The review had left it out, since an empty list
   already offers "Try it with a sample part" and W44 says the next thing to
   do; W72 keeps both and points at the window itself.*
5. **Two parts side by side** in the main window, for comparing runs by eye.
   *Now W57.*
6. **Studio on a scan with no part yet**: model by hand from an empty tree,
   the person in the place of the AI model (the route an outside agent takes
   today), ending in the same checks and files. *Now W60.*
7. **A measured drawing** (views, dimensions, a title block) as a PDF from a
   finished part. *Now `ROADMAP.md` D8.*
8. **The parts' list as a grid of pictures**, for people who know their parts
   by sight. *Now W56.*
9. **A thumbnail for a cleanup job** and a better one for small parts (the
   fulcrum's is a speck in the list). *Now W56.*

## Decisions taken for you, to change if you see them otherwise

1. **The window is called Studio.** It is a name, kept in every language.
2. **Selecting on the cleanup page changes to Revo Scan's way**: a shape
   adds without a key, Ctrl + Shift takes away, Ctrl turns, Shift pans.
   Until now a shape replaced the selection, Shift added and Ctrl took away.
   B becomes Piece and C becomes Clip, as there; the plane moves to K and
   the brush that selects to N.
3. **Studio opens finished CAD parts only.** *(Changed by 7: a scan with no
   part opens too.)* A cleanup's mesh is edited on
   the cleanup page, by the tools of phase 1; sent to Scan to CAD, its part
   opens in Studio.
4. **"Edit in Banana Scan…" stays** as it is, for what Studio does not reach.
5. **Tools that change the scan are not on the ribbon**, only under All
   tools, since the part is measured against the scan. *(Changed by
   `PARITY.md` X34, 25 December: they have a Mesh tab. The scan as opened is
   kept and the part is measured against it, unless you switch.)*
6. **Studio has no Simple level.**

Phase 5 added three, each taken as proposed when its item was built (W60, W52,
W61):

7. **Studio opens a scan with no part too** (W60), which changes decision
   3. A cleanup's mesh is still edited on the cleanup page.
8. **Where "sizes shown in inches" lives** (W52): one choice for the whole
   app in Settings, as proposed, or one per part.
9. **The AI model in Studio spends money** (W61): held to the spend limit of
   a change, asked before the first call of a session, as proposed.

## How it is built

By subagents on Opus 5.6, each with its own files, in rounds; files two
agents must both touch (`index.html`, `style.css`) are edited by exact
replacement only, never rewritten. English texts go in as they are written;
the nine translations are one agent's work at the end. Each round is looked
at in the running app before the next, and committed.

| Round | Work | Files |
|---|---|---|
| 1 | Shared pieces (W1 to W3) | `public/icons.js`, `public/viewcube.js`, `viewer.js`, `app/view.js`, the view's bar in `index.html` |
| 1 | Studio's server (W16, W17) | `src/studio.js`, `service.js`, `desktop/`, `docs/api/http.md`, `test/studio.test.js` |
| 2 | Cleanup tools and layout (W5 to W10, W12 to W14) | `public/clean/`, `#d-clean` in `index.html`, `.clean*` in `style.css`, `src/cloud/select.js`, `cleanjobs.js` |
| 2 | Studio's page (W18 to W20, W22 to W26, W29) | `public/studio.html`, `studio.css`, `public/studio/` |
| 2 | Studio's form (W21) | `public/studio/form.js`, `formmodel.js`, `test/studioform.test.js` |
| 2 | Main window (W30 to W33, W36) | `public/app/`, the head, tools and Settings in `index.html`, `style.css` |
| 3 | Triangles of the mesh (W11) | `src/cloud/meshops.js`, `meshing.js`, `select.js`, `clean/workspace.js` |
| 3 | Sketching in Studio (W27, W28) | `public/sketcher.js`, `public/studio/`, `src/studio.js` |
| 4 | Words and proof (W38 to W40) | `public/locales/`, `test/`, `CHANGELOG.md`, the guide |

## Where it stands

| Item | State |
|---|---|
| W1 to W3 | done 23 December (6eb4bb2): icons, the view cube, the cutaway. The cut is not capped: one looks into a hollow shell (W43). |
| W5 to W10, W12 to W14 | done 23 December (aafa8ec): the cleanup page selects as Revo Scan does, the strip, the plane, the panel in stages. Not tried: the plane through three markers and from a P3 file, Item, Grow, Shrink, the right button under each mouse style (W69). |
| W11 | done 23 December (5181831, 03c8440): with a mesh made the strip turns from Points to Mesh; triangles are selected, deleted and kept, the hole a delete leaves filled on request; the plane cuts the mesh. Tried in the scratch app on a mesh of 85,732 triangles: a rectangle took 4,873, Delete, Undo. Not tried: meshes of millions of triangles (selecting runs on the page's own thread), a real scanner's P3 file. Left: the cleanup presets do not hold the mesh's delete, keep and cut. To do as W42 (the size) and W69 (the rest). |
| W16, W17 | done 23 December (9ac2e37, e038e0a): the session, its routes, the desktop window. Tried on the live engine with the fulcrum, and in the desktop app run from the sources as a separate copy: Studio opens in a window of its own, one a part; Update the part made a new version, which the main window then showed; Close Studio and Discard close the window. Not tried: the app as the installer builds it (W71). |
| W18 to W26, W29 | done 23 December (89bba4a, the form 98c0004): the ribbon in eight tabs with seventy tools, every other engine tool by search, each tool's box with Preview, Cancel and OK, picks in the view, Objects, History, parameters, the fit after each change. Tried in the scratch app: a body check, the search, an edge picked and rounded with Preview then Cancel. Of the ribbon's tools, eight were refused by the engine on the test part with no success seen (sphere fit, sweep, shell, delete a face, split, surface, thicken, freeform) and four were only opened (trim, wrap, change a network, try a round's sizes): to do as W41. Answers and the engine's own sentences are English. "Import a STEP" tried since, and mended (622f6b7): the file went among the part's scans, where a STEP makes the next run a check against it; it now goes to `input/studio/` and is gone once read. |
| W27, W28 | done 23 December (3c7e496): the main window's sketch editor over Studio's view, "New sketch", and "Sketch from the scan's cut". Tried in the scratch app on the fulcrum: a sketch opened from the ribbon and from History, a line, a rectangle, an arc, a relation added by its button; Cancel left the part and its history as they were; a new sketch drawn and kept with Done; the scan cut square to Z, 28 lines fitted, the sketch made and then cancelled away; an existing sketch changed, Done, and "Update the part" kept it as a new version at 98.4 %. The main window's editor still makes its steps. **Open:** while it was built, a step of the main window's editor (`reverse_sketch_edit` in the live session) never came back three times, each on an engine just started, and stopping and starting the engine did not free it; it was not seen again in seventeen later tries, eight of them on an engine just started, and never in Studio. The cause is not known; `src/live.js` sets no time limit on that call (to do as W68). Not tried: the Curve tool in Studio, a cut on a fitted plane, the editor in the packaged desktop app, the dark theme at full size (W70, W71). |
| W30 to W33, W36 | done 23 December (962e322). Not tried: a click on the desktop menu's "Search commands…" itself; what it calls on the page opens the search (W71). |
| W38 | set aside at the owner's word (23 December): English only until told otherwise. A first pass of the nine other languages (635 texts each) is committed at the owner's word (451a2d4), not read through a second time; the texts added since are in none of them (1,295 of 4,567 on 24 December), and `server/test/i18n.test.js` counts them without failing while its `TRANSLATIONS_ON_HOLD` is true (24 December); what a language does have is still checked. To set to false when the translations are taken up again. What the translators found unclear in the English was put right (4008d2e, 3f9f260 and the ribbon's names), and the English catalogue is current (efda6ef, 3332 texts). |
| W39 | done 23 December (df4c89d): the page's tests reach Studio and the cleanup page's selecting; they found no fault in Studio's page. |
| W40 | done 23 December (a5e803f): two new topics in the guide, the changelog, README, FEATURES, the architecture notes. What's new shows the new entries once the version is raised. Brought up to date with W27 and W28 (3c7e496), Studio's Keys box with the editor's keys. |
| W41 | done 23 December (d97a350): 70 of the ribbon’s 70 tools gave a right answer on the engine at `e9fc3e7` (0.15.11), each through its own box’s form and the answer checked (a volume, a radius, a count); 69 by `server/scripts/studio-tools.mjs`, Cutaway in the page; the record is `docs/studio-tools.md`. None was taken off the ribbon. Mended on the way: OK pressed while faces were still being picked threw the picks away (why Shell and Delete a face were refused before); Fit a feature again failed on a feature not fitted since the part was opened; Patch network by curves could leave out the only region of a closed scan, and now asks for a point in each. OK and Preview while still picking have a test of their own since (three, over the real form). A tool’s box marks the field it cannot do without and names what is missing by its label (“Needed: Radius”), in Extrude, Extract, Wrap, Hole, Move the body and Construct too; a tool’s own key opens it afresh where its box only shows a remark. Tried since on the engine: Fit a feature again on an extrusion (11 to 13.001), a draft (2° to 4.997°) and a chamfer (3 to 3.503), and a patch network’s corner moved (rebuilt in 7 s). Left: Fit a feature again buries the fitted number under many groups in its answer, and Edit a patch network lists every feature, sketches too, with node numbers found only through “Read a patch network”. **What the boxes accept** (the commit “Studio’s tools ask before thousands of copies or a size far off the part’s…”): a pattern’s copies are counted before it is sent, by the faces it would make (measured on the fulcrum: 100 copies 70 s until shown, 800 copies 210 s to add with the engine’s page at 2.4 GB, 3,200 not done in 300 s): asked about from 1,500 faces, refused above 10,000; a length over 100 times the part’s largest side or under a micrometre is asked about at its field (“Use it anyway”), in inches too; a swapped smallest and largest value is exchanged with a note; a patch network or an imported STEP that does not build is taken back and its box stays open. The count is now checked wherever a part is changed (the commit “A count too large for the engine is refused wherever a part is changed…”): Features, Try it first, Live, Studio’s Parameters, the API, and by a formula; refused only above the limit and above what the part has now; a person’s own agent in Studio is held to it, the app’s own AI model is not. Taking back a failed step was seen in the app (a STEP with no shape: the reason in the box, the History as before). That has its test since (W74). Open: the agent’s `scan2cad_set` was not called itself, only its route. **Answers in words** (the merge “Studio’s answers in words…”): nothing the engine says to an AI model is shown; faces and measures are named (“plane 4”, “95 % lie below”); a feature fitted again says the number found and the one before first. A round tried at several sizes and a dimension added are answered in a sentence or two in the person’s unit, the engine’s own reply in the copy alone (e1d2631). Not tried: a round held back by earlier rounds and sizes there was no time for (made-up answers in tests only), and a diameter or an orientation measured. |
| W42 | done 23 December (1d3b5e6): a worker reads the mesh and finds the triangles, the brush’s ray goes through a tree, and the selection is a colour on each triangle of the one mesh. On a Revo mesh of 4,355,686 triangles a lasso of what is seen lights in 0.65 to 0.82 s with the view live (before, 1.18 to 1.46 s with the page stopped), the brush keeps 144 frames a second (from 3.5), and Grow, Shrink and Invert on 2.2 million take under 0.1 s (from 1.2 to 1.7 s). The first lasso after a mesh opens waits 1 to 4 s while the tree is made. Deleting 1.2 million triangles took 51 s and Undo 46 s, nearly all of it the engine. Measured on an RTX 5070 Ti in a headless browser. Tried since on the same mesh: Piece 0.45 s, Keep only 105 s, Undo 63 s, a Smooth stroke about 4 minutes, nearly all of it the engine and reading the mesh; and a made-up textured mesh, which keeps its texture through a Delete. Not tried: a weaker graphics card, a scanner’s own textured mesh. GP26 was not needed for this. **The points** were made quick the same day (the commit “Points selected on the cleanup page go on from the selection there is…”): one worker holds the cloud and what the last selections came to, so Grow, Shrink and Invert answer at once and Item in under a second on a scan of 186,000 points; on 2.9 million points Grow after an Item takes 0.3 s (from 59 s), Shrink 0.27 s (from 115 s), Invert 0.07 s (from over 70 s), the first Item still 15 s (from 35 s). The count says “working…” while a selection is worked out, quick clicks no longer queue up, and Delete, Keep only and “plane to selection” wait for it. Old and new gave the same count at every step both ran. **Both open points mended the same day:** on one large scan an Item showed 1,215,341 points where Delete took 1,106,607, because the preview read the cloud without its normals; it reads them now (35 MB and some 10 ms from the first Item), and 0 of 600,000 shown points differ from what Delete takes. A row of Grows or Shrinks is one selection with a count (`clean/resized.js`): 60 Grows, 50 Shrinks and 45 back and forth were taken, and 40 Grows as a step on the large cloud take 7 s (from 121 s). One limit is left, 200 different selections inside one another, said in plain words. Checked on the large cloud through the page’s own selection code, not by clicking in the window. Keep only and “plane to selection” pressed while “working…” wait and run once. A cloud too large for the worker’s memory gives the same counts, only slower (Grow 1.3 to 10.5 s, Item 21 s), with nothing but “working…” to say why. Two scans side by side after zooming in showed only a shred of one: mended (the commit “Two scans side by side are shown whole when the view was zoomed in…”). **Leftovers mended since** (the commit “The Smooth brush takes the whole stroke in one pass…”): a stroke was cut at 200 places without a word; it is taken whole now, up to 3,600, in one pass (200 places on 296,716 triangles 1.0 s; 6 places on 4.36 million 148 s before, 34.8 s now), the line under the view says how long one takes, and both brushes say when a stroke is full. A large scan is said to be one, once. A late answer holds no button on the next cleanup. The wait for the whole mesh stays 1 to 3.4 minutes, as every mesh step is made again. Not tried: the words at the memory’s limit on a scan that large; four of the late answers were mended by reading only. While the tools act on the mesh, the count under the view still gives the points. |
| W43 | done 23 December (45638c2): the cut face filled and hatched, the scan’s own cut a line on it, a handle in the view that drags the plane, the plane set on a face clicked (Engineer, Studio), each part’s cut kept while the app runs. A click on the cut is “the cut”, not a face: Measure works across it, a hint is not offered there. Tried on the fulcrum in both windows and both themes, in the flat view too (W51: the hatch, the handle and a click on the cut are right there, seen in the merged app), and on a mesh with triangles taken out, whose gaps are shut straight across (the cap can then miss material; past 600 open ends there is no cap, only lines). The scan’s line is true to about the spacing of its points (0.3 mm on the fulcrum): for the eye, not for reading 0.1 mm. Tried since: several bodies, filled where they overlap too (mended; a real hollow stays empty), and a scan with no part (a line, no fill). Not tried: the app as installed. Seen once: faint specks along a face looked at exactly edge-on. A cut seen edge-on is one even line now: the scan’s own line is left out while the cut is thinner than about 5 px on the screen. Edit a patch network lists the networks alone, with their points to choose from; Stop says at once that it was heard (stopping itself takes 20 to 37 s, the part kept); a failed feature’s reason is said once; no specks beside a cut seen edge-on. A patch network over the whole plate takes 231 s, 201 s of it the engine laying out; its limit counts that too since `365280f` (24 December), so with one given it ends there, with nothing changed. |
| W44 | built 23 December (9cb4297), its open points mended the same day: a part that is no good match has one line with one button under its sentence and the rest under “Other things to try” (Engineer shows all). The order: read it as inches; check the axes and build again; an AI model where one is set up and none has worked on the part; show me where; set the spray for the next scan. Judged on all eight of the bench’s parts (the last five built by the built-in route) and six others: right on seven; on the eighth, a link with one end broken off and rebuilt whole (92.1 %), it offered “Improve with an AI model” for the end that was rebuilt on purpose. **Mended** (the commit “What to do next is right for a broken part made whole…”): the review says the scan ends there and the part was carried on, with its own pin colour on the page, in the report and in the PDF, and gives the share without the break beside the whole one (the link: 92.1 %, and 99.8 % this side of the break); no AI model is offered for that end. Walls that lean by a draft are told from a scan that lies askew (`server/src/askew.js`: one turn read from all the scan’s flat faces and round axes; the cover reads 1.489° on its largest face and 0° as a whole). The Axes tool mends a scan askew: from the line’s button it opens with the scan stood square, and in Engineer a face is picked to lie flat and a second for the front (a bracket laid 3° askew: 6 angles off before, none after, 99.7 % to 99.8 %). Only parts built from now on get the first two. **Since** (three commits, from “An agent can give the axes as directions…” on): Studio’s Review marks where the part was carried on past its break, real faults first, and gives the share this side of it (the link: 99.8 %, the 11.6 % of the scan at the break left out); the align note and the tilt are of the part as the person laid it; `scan2cad_axes` takes directions, or `square` (a scan 6.36° askew to 0.19°, its fit 86.4 to 99.9 %); a scan checked against a CAD part speaks of that part throughout: Pass or Fail alone, its size from the start, its standard sizes. A gear with whole teeth gone is read by the built-in route since 24 December (8c53eed): its axis and count from the teeth that stand, its flanks from above the base circle, and the engine has to confirm both. Made gears built from start to finish: 18 teeth with 1, 2 and 3 gone come to 97 to 99 % (one stood at 51.6 %), 30 teeth with 2 gone to 98.3 %; the missing teeth alone are marked as carried on. Star knobs, knurls, splines, a ratchet, a sprocket and a gear with 8 of 18 gone are refused, the reason in the log. All four still end “not done”, three of them for angles off (W91). The 11 minutes on the 30-tooth gear were most likely the freeze (W68). An inspection’s align note and log speak of the CAD part (0343468). A drafted part askew: W79. Not tried: a real scan of a broken gear, an AI model’s broken part, a replacement-piece job, the PDF by eye, a build from Simple’s button, a real scan that lands askew by itself. A model that costs money is named beside the button. “Add a scan of it” came with ROADMAP B8 (24 December): offered where part of it was never scanned. |
| W45 | done 23 December (8166bc1): the places over tolerance are one list for the report, the page and Studio (`public/places.js`). Simple’s “Show me where” turns the view to each and says it in a sentence, with Next; Engineer starts a change or a hint from a place; Studio’s Review is clicked the same way. A part with no such place but angles off is walked round by its leaning faces. The PDF no longer calls every face that stands off the scan “Material missing”. Seen on a part with eight places, one with one, and one with three angles off. Tried since: Studio’s Review with six places on each of two parts, each clicked (its row marked, the view turned to it, the sentence and the feature that made it given). A scan checked against its CAD part had no 3D view, so “Show me where” did nothing there: mended (it is shown on the CAD part, and Next goes through the places, the same ones as the PDF’s). Not tried: the PDF printed. |
| W46 | done 23 December (99d3ee5): before a run and under its steps the app says about how long it takes, from past runs by the same route and model (the middle of up to the ten newest, the scan-reading stages by the file’s size). Nothing is said until three are known, nor for a cleanup, the person’s own agent, or a run picked up from a checkpoint. Seen with made-up past runs and one real built-in run. Not tried with an AI model’s runs. |
| W47 | done 23 December (03a7cd8): a scale bar in the main view, the scan before a run, the cleanup and Studio, and the part’s box beside its name (“35.7 × 10.4 × 18.4 mm”). The size stands with the name from the start, read from the part’s record, and where the record has none its room is held, so the view no longer jumps when the model comes in (the view’s height beside a long name: 643 then 631 px before, 631 both now). A part exported in the scanner’s axes keeps its size in the run’s axes from its next export. Two scans side by side have a scale bar each, following its own zoom, and one size for both together. Tried since: a width changed from 10.4 to 12 and kept: the size follows as the version is made and the view does not jump. On the workbench the 3D view no longer moves while a number is tried or a change is made (17 px before); in Simple and in stacked windows a run’s steps still push it down by 140 to 190 px. In a narrow window the view keeps its height as a part or a cleanup opens; left: Engineer’s toolbar wraps at 900 px as a model comes (545 to 507 px). The size is written the same way beside the name and under the view. |
| W48 | done 23 December (2cdd821): each row under Features has Suppress, Roll back to here and Delete (a ⋯ button and a right click), tried live with the fit said, and kept with “Update the part”. A feature that others need is refused in plain words. Seen on the fulcrum: a bore suppressed 98.4 → 93.6 % and back, rolled back to “Lug pad” 83.5 %, a sketch and its bore deleted and put back by Discard, one suppression and one rollback kept by Update and still there after a reload. Tried since: left out (98.4 to 95.9 %), deleted and rolled back, each tried first; a delete and a roll-back kept and brought back; Ctrl + Z and Ctrl + Y across them. Mended: what “Try it first” found stood out of sight when the list was scrolled down. A part made with “export STL” switched off had no 3D view: it is drawn from its STEP now, with the compare to its scan. |
| W49 | done 23 December (37360e8, 50bbd05): a right click that does not drag opens a menu on the part, in the cleanup, in Studio and on a part in the list; the menu key does the same; Studio’s offers the last tool again. Tried with real mouse and keys in all four mouse styles. Left: a long press on touch (W64). On a selection of points or triangles in the cleanup the menu names the count and size and offers Delete, Keep only, Invert, Grow, Shrink and Clear; Grow was run from it. Tried since in Studio: a right click on an edge, a fitted plane and a cylinder gives the fitting menus, and Dimension and Extract opened from there come filled in. Not tried: the desktop window. |
| W50 | done 23 December (b09a03f): Ctrl + Z takes back the last step of the open tool (Measure, Hints, Prepare, Faces) or under Features, Ctrl + Y puts it back, and a part gone back a version offers “Forward again”. Mended on the way: going back a version with Live on left the old version open in the engine. Tried since: a sketch just drawn, Simple (a version, a measurement), and a scan looked at before its run (a hint, a measurement, the Prepare box). Not tried: the desktop app. |
| W51 | done 23 December (96ce7bd): Flat view under Show (Engineer) and Flat in Studio, one setting for both. Turning, zooming, picking, measuring, the cutaway, Prepare’s box and the brush were tried in it; Simple, the cleanup and the marker views stay in perspective. Tried since: Studio’s reference elements in the flat view, drawn right and picked by left and right click. Tried since: a hint placed by a click in the flat view lands under the pointer, and FreeCAD’s two-button turn works there. Not tried: touch. |
| W53 | done 23 December (675bee2): a part number, revision, customer and note are asked for in Engineer and printed with the material, process and description in the report, the inspection PDF and the CSV; the list’s search finds them. **For the owner to decide:** they are set before the first run, as the description is, so a part already finished cannot be given a number; allowing it means writing the PDF again, which needs the engine. The drawing’s title block waits for D8. |
| W55 | done 23 December (3f0a0f8): the main window and Studio open at the size, place and screen they were left at, maximised if they were; a window whose screen is gone comes back whole on the main one; the part last shown is shown again, in the browser too. Seen in the desktop app run from the sources on three screens. Not tried: a monitor really unplugged, screens with different scaling, an installed build (W71). The window Studio's panels can stand in (`PARITY.md` X43) keeps its own place the same way. |
| W56 | done 23 December (932072e): the list switches between rows and pictures, kept in Settings. A cleanup has a picture of its own, made again as it changes, and every part is cut to fill its picture; older parts get theirs at the first look (1 to 2 s each, the tile blank until then). |
| W57 | done 23 December (33be74f): two versions of a part, or two runs, in two live 3D views that turn as one, side by side or one over the other with a line to drag; each side says its fit, both can be coloured on one scale, and the window says when the two were not built on the same scan. Tried since: the dark theme, and two parts of 2.16 million triangles each (7 s to open one, 14 s side by side, about 1.1 GB). Not tried: touch. Version pictures are taken with the bodies on screen (Version 1’s was empty); an old empty one shows the part over its scan. |
| W58 | done 23 December (be11764): parts go in groups by name, folded or open, and a pin keeps a part at the top; scans dropped together are offered as one group. Both are kept with the part’s record, and no folder moves. Seen with 16 to 19 parts. Tried since with 403 parts: 0.1 s to redraw 200 rows (then “Show more”), 20 to 80 ms a letter searched, Ctrl + K open in 0.1 s; a real drop of two files opens New scan with each named. Delete from either menu shows “Deleted… It is kept in the trash for a week.” with Undo for 10 s, which brings the part back and opens it. A part found by its description, group or a field says where the words were found, in the list and in Ctrl + K. Not tried: the desktop shell. |
| W59 | done 23 December (610987c): each open tool has a “?” that opens the guide at its place, in the main window, the cleanup and Studio, and the guide can be searched. Its texts are in `public/guidetopics.js` now. Section, Axes, Measure, Scan faces and the cleanup’s Turn, Smooth, Bridge, Add a dot, Pick the base and Set the axes each have a sentence of their own, and every ribbon tool in Studio opens the one of its tab, in the topic “Studio’s ribbon, tab by tab”; each “?” was pressed and its sentence read. Tried since: Freeform body (a closed solid in 16 s), Surface (6 s), Patch network over a whole scan (a pebble of 20,336 triangles in 13 s, 100 % within) and by curves, each from its box to a result. Mended there: OK stayed live after a result and a second press made the same body again; a new network that failed was told as “Done”. A finished box now offers only Close, and a failed one keeps its form and reason, the next OK replacing the failed feature. Left: the answer of Freeform body and of Review still shows words the engine means for an AI (“no plan set…”). The four buttons beside a scan face were each carried through (a cut, a Ø2.06 hole, a Ø7.86 boss, a sketch made into a boss); mended there: after any change the next press did nothing and the painted faces were gone. “Build again with these axes” ran to its end on the built-in route (about 8 minutes, 97.5 %). A curve started on a point is joined to it, as lines, arcs and circles are, and a rectangle’s corners since (W89). The specks beside a cut were in Studio too, and in slanted views: the scan’s line now lies whole over the part’s, and is left out edge-on and from behind (0b37072; 56 pictures before and after). |
| W60 | done 23 December (b0f5461), decision 7 taken as proposed: New scan has “Model it by hand” (Engineer, under More details). The scan is prepared, the job waits holding neither the queue nor the engine, and Studio opens on it with nothing modelled; “Update the part” ends it in the same checks, review, files and report as any run, and no AI model is asked. The part is taken as drawn. If the finish fails, is cancelled or the app stops, the job waits again with the work kept. Seen on the fulcrum’s scan: a sketch from the scan’s cut, an extrude, the work offered again after a reload and a restart, a finish with STEP, STL, 3MF, PDF and a report “by hand, in Studio”. Tried since: a part modelled by hand to its end (sketches from the scan’s cut, two extrudes, a chamfer, a draft, Update the part: “The part is made, 77.1 %”), the fit tools with no body, and a finish cut short by the engine: what was modelled is kept and Studio offers to pick it up; its sentence, which repeated the heading and named an engine tool, now reads “The engine stopped while it was being finished. Update the part again.” Left: a by-hand run’s step list shows Modelling to Writing the report though it stops at “Your turn”. Not tried: the desktop notice and tray count. A part modelled by hand has its own list of steps, before your turn and after it. |
| W62 | done 23 December (c8314ef): an extrude’s distance, a revolve’s angle and a round’s radius are dragged in the view. **For the owner to see:** the engine’s own preview takes 1 to several seconds, so a light ghost follows the drag and the engine builds when the drag rests or is let go: the item’s “under half a second” is met by the ghost, not by the engine. A round being edited has its handle too, and Esc in a drag leaves the box as it was before it, a preview the drag began taken away (both mended the same day). Tried since: Esc in a drag puts the number back and letting go then does nothing; a round being edited has its handle. Mended there: a radius that does not build put the engine’s long reason in the line at the bottom, which widened the page to 3489 px in a 1500 px window and pushed the view, the handle and Update the part out of it. The other extrudes and a coil have theirs since (W78); none for a round with no straight run. |
| W63 | done 23 December (897e3d0): E, H, I, M and Shift + F open Extrude, Hole, Measure, Move a face and Round with what is picked filled in; Enter opens the last tool again. Tried on the fulcrum, and again after everything else came in; Enter on a History row edits that feature. |
| W67 | done 23 December (12a7313): the sketch editor shows the scan itself under the sketch in both windows, its triangles or its points, all of it or what lies near the sheet, as strongly as wanted; it is turned to look with the middle button, and a point can be taken from the scan. On the fulcrum the lug’s bore, not in the cut, is seen, and a circle drawn over it by eye read Ø2.518 for Ø2.5. Tried since: a real cloud of 95,239 points, which the app meshes while preparing it (112 s, 200,035 triangles), shown under the sketch at once with “Within 1 mm” right; and a mesh of 4.36 million triangles (preparation thins a scan to 400,000 unless that setting is raised): Studio opens in 35 s, the sketch editor in 3 s with “Opening the part…” for 16 s more, and a new cut height takes 8 s with the old sentence left standing and nothing to say it is at work. Not tried: a point taken from the real cloud. The sketch shows before the scan’s cut, and the editor says what it is at (4.36 million triangles: the sketch at about 22 s, the cut at 38 to 55 s; it waited for both before). |
| W68 | done 23 December (e4e939e): a sketch step the engine does not answer in 20 s is given up with its steps kept, and “Try again” makes them on a fresh engine, in the main window and in Studio. The cause found: the engine’s page freezes for good in Chrome 159 (a background compile job of its JavaScript engine that never finishes; the page’s next clearing of memory waits for it), seen in 3 of 6 fresh starts and in 0 of 6 with Chrome’s `--js-flags=--no-turbofan` (six clean tries are no proof). **Every engine call is watched since** (the commits “A run whose engine page freezes goes on from its last save on a fresh engine…”, “Studio goes on from its last save when the engine freezes…”, “SCANLOCAL_ENGINE_TURBOFAN=off…”): the freeze was met in ordinary builds on Chrome 159 too (3 of 7 page starts on the plate, in `section_cut` and `reverse_body_compare`), not in the desktop app’s own Chromium 156 (0 in 20 sketch tries and 4 builds, which is no proof). Silence alone is no sign (Patch network was silent for 49 s and came out right), so after 15 s of silence the processor time of the page’s own thread is read for 5 s: no work at all means frozen, and the page is closed after 21 to 26 s where a call used to wait some 34 minutes; a page still at work is left for 11 minutes. A run then goes on once from its last save on a fresh engine and says so; a second freeze ends it with its save kept. Studio goes back to its last save and says what is lost; Stop on a frozen page takes about 10 s (from up to 120 s), stopping the engine with Studio open 11 s (from 30 s). Seen on real freezes and on freezes made on purpose (a build frozen once finished at 99.4 %; frozen twice it failed with the sentence). An AI run loses up to 3 turns since its last save. **A change goes on too** (three commits, from “A frozen engine is no longer taken for a refusal…” on): a change in words is saved every 4 turns and when the model finishes, and goes on once from that save, the model told what stands and not asked again where it had finished; numbers under Features are made again once; a change asked for in Studio, by the app’s model or the person’s own agent, goes on once with each step saved, and a second freeze leaves the part as it was before the change. A cleanup’s mesh is made again once. Seen in the app with numbers and with the mesh (frozen twice in the export: “…the change stops here. The part is as it was.”, the files the same byte for byte); changes in words and Studio’s Ask ran in tests with the made-up model only. A freeze is no longer taken for a refusal by the steps that can do without their answer (some twenty places in the run, the model’s side and the cleanup). A page starved by a busy computer is told from a frozen one: the guard also reads whether the thread waits or is ready to run, whether the program’s other threads get their turn and whether the drawing process is at work (the engine held to one processor at idle priority under two busy processes: the old reading said frozen at 4 of 7 looks, the new at none), and after a sleep the page has its whole time anew (a made-up clock only). Cancel on a frozen page in the app ends in about 2 s, and the next part no longer spends its one freeze on the page the cancelled one left; quitting with a build or a change frozen takes about 0.3 s and leaves nothing running. **For the owner to decide:** `SCANLOCAL_ENGINE_TURBOFAN=off` is there and not set (with it off: no freeze in 6 builds; smoothing a mesh 1.6 to 2 times as long, whole builds no clear difference on a loaded machine; not read by the desktop app); whether to start the fresh engine with it off after a freeze; whether more than one freeze a run is allowed (both decided and built since: W88). The 30-tooth gear that once took 11 minutes was run again from six fresh starts: the page froze in two, was closed after 24 s, and the run went on from its last save. **Open:** why the page freezes; on macOS the thread’s time cannot be read, so a freeze is noticed only after 11 minutes (`ps -M` or `proc_pidinfo` could give it); Linux’s reader is tested on recorded lines, not on a live Chrome; `section_cut` froze for real in two of four full builds of the plate, and two in one run still end it. Not tried: a paid model or a real outside agent through a freeze, the new reading inside the desktop app, the built desktop app, a real sleep. A report for Chromium is written (at the foot of this file), not sent. |
| W69 | done 23 December (99658d9): the six tried by hand on Revo scans: the plane through three markers; Item, Grow, Shrink and the right button under all four mouse styles; the mesh cut along the plane; the plane from a P3 file of our own writing. Mended: the cut’s flat face had up to 193 triangles of no area, now none or up to 3; a preset says that a plane’s cut is not in it. Left: a real scanner’s P3 file; there is none in the test data. |
| W70 | done 23 December (0b8220f): all seven tried on the fulcrum. Mended: Studio left with a sketch open came back rolled back with no word why; the later features are now put back, the sketch kept as far as it had got, and the page says so. Mended the same day: a sketch shown in the view is picked by a click on its lines (a face in front still wins); a sketch on a plane fitted to the scan opens over a cut a little off it in the main window too (1347 of 1351 points within, where the cut at 0 gave 15.9 %); and a sketch on a face of the part, which did not open at all in either window, opens. |
| W72 | done 23 December (8202cfa): the first finished part and the first cleanup each show three small notes beside what they name, once; Help › Show me round plays them again. People who update with parts already made see them once too. |
| W54 | done 23 December (c664781): the changes under Features and the sketch open in the editor are kept beside the part as they are made (`unsent-edits.json` in the part’s folder), and offered when it is next shown: “Take them up” or “Let them go”. Tried on the fulcrum: the same fit after a reload (98.4 → 95.9 %), a half-made sketch back with its steps, a new sketch on a plane, edits that no longer fit named and left out, two windows, Studio open, the service stopped and started, cleared by “Update the part”. Another version’s edits are not offered; any part made anew clears what was kept. Tried since, with four faults mended: an update that failed showed its reason nowhere and the typed numbers left their fields (now the reason stands under Features and the edits stay, after Cancel too); Cancel on a change spoke of the first build’s “45 turns of modelling” and its checkpoint; “Build again” and “Build again with these axes” let kept edits go without a word (they say so first now); a cancelled built-in run spoke of “the turns paid for”. Kept face edits are offered again after a reload and taken up. A part counts as the same one by when it was made, not by when its last run ended. The reason a change was not made now stands beside the tool it was asked with, or once in red at the part’s head when its line is out of sight or another part was shown (seen with Features, Feature and Faces); the words of these mends have tests. A change by numbers no longer shows the first build’s turns and cost under its steps. Not tried: a change in words refused by a real AI model, a real refusal from Scan faces, the AI model’s own cancel question, a step given up (W68) while kept steps are made again, the desktop app. |
| W64 | built 23 December (d02897b), **no finger and no pen has tried it**: two fingers move every 3D view whatever tool is in hand (together they pan, apart they zoom, twisted they turn it; three turn it any way), and a drawing under way is called off without a mark. The cleanup’s strip has Take away, the sketch editor pans and zooms with two fingers, a pen’s eraser end takes away, a long press opens the view’s menu, and buttons are at least 40 px for a coarse pointer. Tried with made-up touch and pen events in a headless browser. Tried since with made-up events: a long press on the parts’ list and on a feature row, one to three fingers in the two-parts, markers and frames views, Take away with all seven tools, the eraser end with rectangle and brush. In the sketch editor a finger held still placed a point where it should end the line, and a line begun by taps was not shown: both mended. Not tried: a real touch screen or pen. |
| W66 | built 23 December (daac1bd), **never heard: no screen reader was run**: Windows’ contrast themes are followed in every window (system colours only), every control is named, focus goes into a tool’s box and back to its button or History row after a rebuild, the arrow keys move along the ribbon and the toolbars, and what a change did is said (“Rebuilding…”, then the fit; the points left after a cleanup step; a selection’s count). Looked at with the browser’s emulated contrast, dark and mostly light, and by keyboard; read from the accessibility tree. For the owner’s ear with Narrator: a feature changed in Studio (the fit said once, focus back on the row?), Round’s box (too much read at each field?), OK with a field missing, a cleanup step switched off and on, the main window’s tools by the arrows. By mouse alone still: picking a place in a 3D view, selecting on the cleanup page, drawing in the sketch editor. The cleanup’s stages and Simple were looked at since in emulated contrast, light and dark: points without a colour were pale grey on white (about 1.35:1), now dark. The status texts of one whole cleanup were logged: each step had given the point count twice and the queue strip was read with all its buttons; now each change is said once. Both points left there are mended since: a run’s start is said once and by name, and a tidy that takes nothing away says so. Still never heard with a screen reader. Not tried: a real Windows contrast theme, the desktop window. |
| W52 | built 23 December (its commit “Sizes shown and typed in millimetres or in inches…”), decision 8 taken as proposed: Settings has “Sizes in: millimetres / inches” at the top beside Language, one choice for the whole app. In inches every length the windows show and take is in inches (four decimals where mm has two or three), in the main window, Studio and the cleanup page, the report, the inspection PDF, the cleanup’s report and the parts’ CSV, which says so in its head. A text box also takes `1/4`, `1 1/4"`, `6.35 mm` and `0.25 in`; a number inside a formula is mm. The model, the engine, the files (STEP, STL, 3MF, DXF), the log, the points’ CSV and what the AI model is told stay in mm. Seen with the real engine on a made-up 3 × 2 × 0.5 in plate with four Ø0.25 holes: 0.2500 under Features, in Studio’s sketch editor, the report and the PDF; 0.3 typed in inches sent exactly 7.62 mm. Left in mm: feature names (“Round R0.50”), older changes’ bare numbers, Pattern’s “Angle or spacing” and a dimension’s nominal and limits (labelled “mm or °”). **Finished the same day over what came in beside it** (the commit “Inches in what came in beside them…”): Studio’s tips give their defaults in inches (they said “in; 0.1 by default” where the 0.1 was mm), two kinds of box that still took mm are brought over, the cutaway keeps a typed 0.125 in, handles drag in round inch steps, and the guide, the parameters under Features and the desktop notices follow. Tried in inches: a cleanup step (0.03 in reached it as 0.762 mm), calibration (4.961 in read as 126.0094 mm), the look-over before a run, 241 of Studio’s boxes (Extrude dragged to 0.7800 in gave 19.812 mm; “3/4” reached the engine as 19.05 mm), the report and the inspection. `test/unitwords.test.js` finds the next bare “mm” in a page text. Also left in mm: boxes labelled mm² or “mm or °” (a linear pattern’s spacing is one), marker dots, some of the engine’s own descriptions. Not tried: a printed PDF, a desktop notice on screen, the scanner panes, another language. |
| Faults the build found, mended | 23 December. **In Studio and the sketch editor** (nine, f397890 to 49aed96): “Update the part” asked about a tool whose box only showed its result; a box dragged off the view slid the whole view; a line, arc or circle drawn from a point or a centre is now joined to it; the editor’s busy sign could stay on for good; Discard during a compare read as a loss; “sheet metal” for a sheet; Sweep’s path not marked as needed; a sketch from the scan’s cut on a fitted plane followed the surface’s roughness (201 chains straying 0.95 mm, now 3 outlines straying 0.14 mm, the scan read 0.25 mm to the side an arrow shows, with “Other side”); stopping a frozen engine with Studio open took 33 s, now 11 s. **Runs and quitting** (979bf04 to 35c3ad7, 9ae9b88, 623852f): a part open in Studio could be queued to build again from the main window, and is now refused with what to do first; a run just leaving the queue as the app quit dropped out of it; quitting waited up to 4 s for the page’s own connections and could leave the engine or the model runner running when a job would not stop; a second quit cut the first short; an installed app took the engine’s and the model runner’s folders from the environment. Proven by tests; the desktop app itself was run from the sources for the quit, not as installed. **Paid runs** (the commits “Build again with another model opens on the built-in route…” and “A part built again follows Settings as they are now…”): a part once built with a paid AI model was built with it again though the AI model was switched off in Settings, and “Build again with another model” opened on a paid provider with Build ready; a finished part now follows Settings, a model that costs money is named before Build again, Try again or Resume is pressed, and a run that never finished keeps its own model, named. Still without a sight of the model first, by the code: the queue after a restart, the inbox and watched folder, the scanner, the cleanup’s “Send to Scan to CAD”, and the MCP tools and the CLI, all by Settings. A part queued while the AI model is off used the paid model if it was switched on before its turn: it waits for an OK since W77. **The main window** (five more): Ctrl + K finds a part by number, revision, customer, note and group; the inspection PDF of a scan held against a CAD part no longer says it was modelled; the report says “Material missing” or “Material extra” for the engine’s “off”; a marker file whose markers lie off the scan is said as that; leaving a cleanup while its points load no longer shows an error. **The page’s own test** waits on conditions now, and a failing test no longer takes the next with it. **Studio, a second round** (nine commits, “The main window’s sketch editor too opens a sketch in the scan’s surface…” to “A sketch under Features is not opened while Studio has a part…”): what the rows of W41, W43, W62 and W70 say, and “Edit the sketch” in the main window while Studio has the part says so at once in place of an empty editor. **Studio’s words** (the commit “What the engine refuses in Studio is said plainly and once…”): about 150 wrong inputs were put through the boxes of 61 of the ribbon’s tools, and what came back is put plainly by rules in one place: no JSON, tool names or kernel errors, said at the field it is about where that is known. A sketch with several closed regions offers each as a button in Extrude and Revolve; a long reason shows its first sentence and the size that would work, the rest under “Read more”, in the box or the banner and not both. Each field has a short description, the app’s own for the twelve commonest tools, with the engine’s whole text under “More about these fields”. Not heard with a real screen reader; no wrong input was tried for Inspect the mesh, Find faults, Patch network, Review, Import a STEP, Sketch from the scan’s cut, Edit the sketch and Cutaway. **Cleanup, papers and the queue** (six commits, from “An Item shown and counted on the cleanup page is the very points Delete takes…” on): an answer that comes late stays with the cleanup it was asked of (a late Delete had put its steps on the next cleanup opened, or thrown on a CAD part; marker dots and the scan check of one were shown on the next), guarded for steps, dots, pieces, gaps, the scan check, tidy, align, paste pose, planes, AI help, points and compare; not tried live for AI help, align, paste pose, gaps and planes, and no test of its own. The 3D view keeps its height from the first frame (cleanup in Engineer was 785 then 764 px; Simple 670, 698, 660, 643 px), checked by the page’s own test; a window so narrow that the note takes two lines is not tried. The papers of a scan checked against a CAD part say “the CAD part” throughout and “checked against a CAD part” in place of “route: inspect”, without the empty “How it was built”; the verdicts on standard sizes still say “built Ø…” there. A job taken from the queue as the app stops is first in the queue at the next start; not tried in the desktop app. “Loading the part…” could stay over the 3D view for good: a part drawn again within 150 ms while it loaded, or one passed over for a part that was there quicker (in the app since the audit of 30 November; it was what twice stopped the page’s own test). The cover now goes with the last load of the part shown (`app/cover.js`). |
| W61 | built 23 December (its commit “Ask for a change in words, in Studio…”), decision 9 taken as proposed. “Ask for a change” is in Studio’s head: the AI model works on the part as it stands there, with the person’s unsaved steps and what they have picked; each thing it does is a step in History with an “AI” mark and the fit after it, to edit, suppress or undo, and nothing is kept until “Update the part”. It is asked once a session and for one model, held to the spend limit of a change (checked after each turn, so the last turn can pass it), at most 25 turns, with Stop; while it works the person’s own changes wait. A change sent from the main window for a part open in Studio is refused, with “Go to Studio”. **Tried with a made-up model on this computer only: no real AI model was ever called, so how well one follows Studio’s instructions is not known.** Seen with it on the fulcrum: the question before the first call, a round and three parameter changes one by one (98.4 % to 98.0 %), Stop, the limit, the steps undone by hand, the window reloaded mid-run, Update and Discard. **Your own agent** joins the same way over MCP (its commit “Your own AI agent makes a change in Studio…”, the same day): “Let your own AI agent do it” in the box, a yes each time and no money question, and `scan2cad_jobs` lists it as a change in Studio. Its steps show with the fit after each, it cannot undo the person’s own, and `finish` keeps nothing. Stop, 10 minutes without it, or Studio’s window gone for 3 minutes ends it, and its next call is told how. Seen on the fulcrum with the app’s MCP server driven by a script: steps, refusals, Stop, Discard, and Update as a new version. **No real agent has tried it.** Tried since with the made-up model: a scan with no part yet, the dark theme (all readable), the agent’s waiting card with the time it gives up, and Stop (“Stopped. It had changed nothing.”). |
| W71 | tried 23 December in the desktop app run from the sources (its commits “A right click in a text field of the desktop app…”, “The desktop app’s Help menu has Show me round too”, “A click on the desktop app’s notice shows the part it is about…”); **the built app is still to do.** Studio with its sketch editor, the menus, the keys (none swallowed by the shell), right clicks, modelling by hand, the windows as left, quitting, unsent edits and the views were each run once on the fulcrum. Mended: no cut, copy and paste menu in text fields, a click on a notice that did not show its part, Show me round missing from Help. Quitting took 0.2 to 0.9 s with the engine on and 0.6 s with Studio open; one quit in about a dozen took 8.6 s (Studio open, after six minutes of sketching). **The six faults that trial left** (six commits, from “The taskbar button is yellow for a part waiting to be modelled by hand too…” on): five mended. A run cut short says how far it had got, for the built-in route too (“…while the part was being modelled. The scan is kept as it was prepared: modelling starts again from there.”); a part with no activity yet no longer shows “143 lines” of the part before it; on Windows and Linux Studio’s window has its own menu (Search tools, Guide by F1, Keys, Update the part act in Studio; Add a scan and Settings bring up the main window); the taskbar button is yellow for a part waiting to be modelled by hand, as the tray counts it; a call to the engine takes its listener off the session’s signal once answered (52 listeners and as many late cancellations after one sketching session, now none). **Not mended:** the slow quit’s tail is Electron’s own closing (of a 16.3 s quit 0.9 s was the app’s; a bare Electron window took up to 2.2 s on the loaded machine), likely the load and not proven; the log now names the step a slow quit waited for and where the app’s own part ends. Not tried: macOS, where the one menu still acts on the main window; from Studio’s menu Add a scan, the update box and “Run a program”. Windows shows no notice from the sources, so a notice on the screen and a click on it wait for a built app, as do the page’s files out of the package, “What’s new” after the version is raised, and the pinned Electron (the trial ran an older 45.4.1). |
| W73 | done 24 December (669b36b): while a part is changed or built again, the view keeps its place and its height, in both levels. The run’s steps stand in the view’s lower right corner, and the lines over the view stay, greyed. Read frame by frame: in Simple at 1280 px the view went from 248 to 522 px and back before, and stands at 248 now. A first build by the built-in route has a line where the finished part’s comes. **For the owner to see:** at its least height, 280 px, the steps cover a corner of the part. Still moves: by 21 px in Engineer at 760 px wide, by a line where the result brings or takes “what to do next”, and at the start of a first build as the axes card goes. Not tried: a first build by an AI model. |
| W74 | done 24 December (33f9f9d): when a tool’s step is taken back is decided in one place, `studio/another.js`, with a test for each way it can end. |
| W75 | done 24 December: with the tools turned to the mesh the line under the view counts its triangles and gives the mesh’s own size, and the points again with the tools back on them (`clean/countline.js`). |
| W76 | done 24 December (`cloud/meshplayed.js`): each mesh made is kept under a name worked out from all that made it (up to four, 500 MB beside the latest), so a new step is made on the one before it and Undo and Redo bring one back with no step played. A cloud mesh of 2,425,535 triangles, on the engine, each made as before and as now on a busy machine: a stroke of Smooth 98.7 and 115.0 s before, 49.4 and 47.3 s now; Undo 103.8 s before, 9.7 s now; Redo 10.2 s. Of 253,836 triangles: a stroke 6.2 to 7.2 s before, 5.6 s now; Undo and Redo 1.5 s. Every STL was the same byte for byte both ways. A stroke still takes most of a minute on the large one: the engine opens the mesh, checks it and writes it for each. |
| W80 | done 24 December: past 60 on one another a selection is written as a row, the first and then each step on it (`clean/selectrow.js`), so a selection of hundreds of steps is sent, kept, played and undone as any other, and takes the same points and triangles as before. Only the last step is worked out anew, as before. Selections nested another way (inside a second part, which the page never makes) are still refused past 200. A selection's request may hold 16 MB. The step list and the tests; in the page, 80 presses of Grow on 47,670 points were answered in half a second. The page's own reading of a mesh selection takes the rows too (`mesh/meshpick.js`). |
| W86 | done 24 December but a scanner's own P3 file, which waits for one: nothing had to change. A real scan five times over, 14,403,160 points with normals, opened in the page: the first rectangle says “working… This is a large scan, so selecting takes longer here.” and is there in 1.2 s, the next says “working…” and takes 1.9 s, Grow 17.8 s. Reading the file took 11.2 s. Its marker dots were looked for in 38.6 s by the clock, 37.8 s of them work, so on a machine with little else to do (it had other work, but not enough to hold it up). The scan has none, and no colour: a cloud that large with dots or colour was not tried. |
| W77 | done 24 December (89f9352), as the owner decided: asked first where nobody pressed a button, else the model named. One gate, in the queue: a press names the paid model and agrees to it for that run; the inbox, a file opened from the file manager, a queue kept across a restart, or a model changed since the press wait for an OK (in the list, the part’s pane, `scan2cad allow` or `POST /api/queue/allow`), keeping their place while the others go on. A paid second opinion or fallback nobody was told of is left out of the run. Left: the desktop notice seen in the running app; “Scan with …” and a cleanup’s last answer with a paid model set up. |
| W78 | done 24 December (ad01b9f, 8da91da): an extrude of a body’s face, the offset of “To plane”, both sides at once and a coil’s length are dragged in the view; from a body’s skin, the end alone. Each seen on the fulcrum, in inches too. **For the owner to see:** a coil is built on Preview only, not as it is dragged: one turn took the engine 14 s, 3.5 turns 95 s, and one of 3 turns gave up at 300 s on a busy machine. Up to a face, a body or the scan there is nothing to drag. The engine (0.15.11) changes an extrude pulled from a face and then refuses with “There is no feature 0.”; `studio.js` reads that as done, the engine’s own fault is still there. |
| W79 | done 24 December (7f3704b): walls that lean evenly about upright say that the part stands square; evenly about another way, that it lies askew, where a boss, a bore or square ribs say so too. Of 48 ways of lying 1.5 to 3° askew, a 5° dome with a boss is found in 35 (none before), a ribbed one in 46 (28), the cover of the test bench in 44 (29); no alarm on any of those parts laid square, and none new in 320,000 made-up ones. One tried to its end: a 5° cover the engine had laid 6.9° askew came out at 56.2 % and 22 angles off as laid, and at 99.3 % with none off after the axes the app proposed. Not to be told: a cover whose drafts are uneven, with nothing on it undrafted (28 of 48, as before). A little worse: uneven drafts with a flat top are missed in 3 to 6 % of made-up parts, 1 % before. |
| W87 | done 24 December (6001a58): the report and the inspection PDF made of 13 cases in millimetres and inches and most of them looked at page by page. Mended: a long name that shrank the whole page, one section that filled a page (a shaft’s PDF goes from 6 pages to 4), headings parted from their tables, tables cut with no head on the next page, a scroll bar printed. **For the owner to see:** a part built with no AI model says “No target set” where it said “Not met” in red. A warning of the check or the export is no longer added again at each change. Left: the last page often holds one picture alone. |
| W89 | done 24 December (201f1dc): a rectangle’s corners are joined to the point, centre or line’s end they are put on, first corner and last, in both windows; one Undo takes both back. |
| W88 | done 24 December: a run, and a cleanup's mesh, goes on after the engine froze up to three times, not once; the fourth freeze ends it, its save kept. After the first freeze every engine page, in the service's browser and in the desktop app's own window, runs without TurboFan until the app is started again, and the log says so; a sketch step given up after 20 s counts as one. A change to a finished part goes on once, as before. Tried on the real engine with its page held up as the freeze holds it: found in 22 to 23 s, gone on with, the fourth said plainly. In Electron 45 the switch given to one window was measured to act there alone (a script loop 2.5 times slower in it, as fast as before in the next). Not tried: the real freeze itself, and the built desktop app. |
| W90 | done 24 December (255c9c8): a whole gear is read again from a fifth, then two fifths, of its teeth’s height up, and that is kept where the flanks lie clearly closer; one that is an involute down to its root is left as read. Of 45 made gears of 12 to 40 teeth, 19 were named right before and 45 now. The 18-tooth one built whole: 25° and 75.2 % within ±0.1 mm before, 20° and 100 % now. The Artec gear is as it was (54.4 %) |
| W91 | done 24 December (ec11607, 62d4ee4, 82f47e7): teeth that reach less past their middle line than a gear’s, or stand lower and lie off involutes, are a spline’s (15 of 19 made splines were taken for gears before, none now), and are built as one tooth patterned round the turned body (`splines.js`), its sides flat or, on an involute spline, arcs. A 10-tooth hub: a false gear at 79.1 % before, 94.7 % in 45 s now. The angle check leaves out a gear’s flat feet between its root and base circles, and the faces of a tooth made whole, known by the gear feature that made them and its circles, never by their size; the log and the report say how many. Its ±0.5° and every other face are as before. A gear with a tooth gone: 38 angles off before, none now |
| The page’s own test | run once on the first round together (8d8900d): 16 of 17, then 17 of 17; the one failure was the test reading the view before the part’s size had come. Both are mended since (the test waits for the model; the size stands from the start). To run once more on the whole at the end. |

## The engine's freeze: a report for Chromium, written and not sent

For the owner to send or not (W68). Nothing was sent.

> **Renderer hangs forever: a concurrent TurboFan job never finishes and the main thread waits for it in GC**
>
> Chrome 159.0.8154.113 (V8 15.9.128.73), Windows 11, headless=new. Not seen in Electron's Chromium 156.0.8078.159 (V8 15.6.75.113) in 24 tries.
>
> A page doing heavy numeric JavaScript (a 2D sketch constraint solver, CAD geometry) stops for good. One V8 background thread uses a full core without end (37 s to 130 s of CPU over the time watched). The main thread uses no CPU at all. In a trace, a concurrent optimization job queued from the solver never completes, and the main thread's next garbage collection waits for it. `Runtime.evaluate`, `Performance.getMetrics` and `Debugger.pause` are never answered.
>
> Frequency: about half of fresh page starts with a short sketch-editing script (6 of 10), and 3 of 7 in a longer modelling run. With `--js-flags=--no-turbofan`: 0 of 6 in each.
>
> To reproduce: start Scan2CAD Local's service from source with system Chrome, open a finished part's sketch in the live view, move one line end, add a circle, undo, repeat. Stop and start the engine between tries. It usually shows within five. A trace can be supplied.
