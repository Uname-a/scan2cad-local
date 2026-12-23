<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Scan2CAD Local: the window's layout, hand tools for cleanup, and Studio — the plan

Written 23 December 2026, on `dev` at `15155ae` (0.12.0). Ids `W1` to `W40`.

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
  column's width dragged and kept; light and dark as the app.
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

## Other things worth doing, not in this plan

1. **Suppress, delete and roll back from the Features tab** of the main
   window (they are in Studio; the tab could offer the two commonest).
2. **A right-click menu in every view**: Fit, the views, Measure from here,
   a hint here, ask about this place.
3. **Touch and pen** for the selection tools (a tablet beside the scanner).
4. **A first-run tour** of three steps for each of the two paths.
5. **Two parts side by side** in the main window, for comparing runs by eye.
6. **Studio on a scan with no part yet**: model by hand from an empty tree,
   the person in the place of the AI model (the route an outside agent takes
   today), ending in the same checks and files.
7. **A measured drawing** (views, dimensions, a title block) as a PDF from a
   finished part.
8. **The parts' list as a grid of pictures**, for people who know their parts
   by sight.
9. **A thumbnail for a cleanup job** and a better one for small parts (the
   fulcrum's is a speck in the list).

## Decisions taken for you, to change if you see them otherwise

1. **The window is called Studio.** It is a name, kept in every language.
2. **Selecting on the cleanup page changes to Revo Scan's way**: a shape
   adds without a key, Ctrl + Shift takes away, Ctrl turns, Shift pans.
   Until now a shape replaced the selection, Shift added and Ctrl took away.
   B becomes Piece and C becomes Clip, as there; the plane moves to K and
   the brush that selects to N.
3. **Studio opens finished CAD parts only.** A cleanup's mesh is edited on
   the cleanup page, by the tools of phase 1; sent to Scan to CAD, its part
   opens in Studio.
4. **"Edit in Banana Scan…" stays** as it is, for what Studio does not reach.
5. **Tools that change the scan are not on the ribbon**, only under All
   tools, since the part is measured against the scan.
6. **Studio has no Simple level.**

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
| W1 to W3 | done 23 December (6eb4bb2): icons, the view cube, the cutaway. The cut is not capped: one looks into a hollow shell. |
| W5 to W10, W12 to W14 | done 23 December (aafa8ec): the cleanup page selects as Revo Scan does, the strip, the plane, the panel in stages. Not tried: the plane through three markers and from a P3 file, Item, Grow, Shrink, the right button under each mouse style. |
| W11 | done 23 December (5181831, 03c8440): with a mesh made the strip turns from Points to Mesh; triangles are selected, deleted and kept, the hole a delete leaves filled on request; the plane cuts the mesh. Tried in the scratch app on a mesh of 85,732 triangles: a rectangle took 4,873, Delete, Undo. Not tried: meshes of millions of triangles (selecting runs on the page's own thread), a real scanner's P3 file. Left: the cleanup presets do not hold the mesh's delete, keep and cut. |
| W16, W17 | done 23 December (9ac2e37, e038e0a): the session, its routes, the desktop window. Tried on the live engine with the fulcrum, and in the desktop app run from the sources as a separate copy: Studio opens in a window of its own, one a part; Update the part made a new version, which the main window then showed; Close Studio and Discard close the window. |
| W18 to W26, W29 | done 23 December (89bba4a, the form 98c0004): the ribbon in eight tabs with seventy tools, every other engine tool by search, each tool's box with Preview, Cancel and OK, picks in the view, Objects, History, parameters, the fit after each change. Tried in the scratch app: a body check, the search, an edge picked and rounded with Preview then Cancel. Of the ribbon's tools, eight were refused by the engine on the test part with no success seen (sphere fit, sweep, shell, delete a face, split, surface, thicken, freeform) and four were only opened (trim, wrap, change a network, try a round's sizes). Answers and the engine's own sentences are English. |
| W27, W28 | in the making |
| W30 to W33, W36 | done 23 December (962e322). Not tried: a click on the desktop menu's "Search commands…" itself; what it calls on the page opens the search. |
| W38 | set aside at the owner's word (23 December): English only until he says otherwise. A first pass of the nine other languages (635 texts each) stands in the checkout's language files, not committed; the texts added since are in none of them, and `server/test/i18n.test.js` fails for those languages meanwhile. What the translators found unclear in the English was put right (4008d2e and the ribbon's names). |
| W39 | done 23 December (df4c89d): the page's tests reach Studio and the cleanup page's selecting; they found no fault in Studio's page. |
| W40 | done 23 December (a5e803f): two new topics in the guide, the changelog, README, FEATURES, the architecture notes. What's new shows the new entries once the version is raised. To be brought up to date when W27 and W28 land. |
