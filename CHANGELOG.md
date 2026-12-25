<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Changelog

What changed in Scan2CAD Local, newest first. The version is in
`desktop/package.json` and `server/package.json`, and in the installers'
names. The engine is Banana Scan at the commit `engine.json` pins.

## 0.13.0 — 2026-12-25

**In short.** Holes of a pattern go right through a part made without an AI
model (some were closed by a skin a thousandth of a millimetre thick). The scan
can be mended in Studio's Mesh tab, a CAD file or a second scan laid beside the
part and compared, and surfaces laid over a shape by themselves or by hand.
Moulded parts keep their slanted walls. Captures of any maker's scanner clean
up better, in a workspace of its own. The app can update itself from here on.
A part changed with the new tools does not open in 0.12.0.

- **Moulded parts with small rounds.** Without an AI model, a solid moulded or
  cast part whose walls lean is now built as it was drawn: its outline is taken
  where the walls run straight, not on a round, so the part no longer comes out
  too small or with wrong corners. Each boss, hollow and notch is a step of its
  own, and the draft, each round and each height are numbers you can change. A
  cover with small rounds outside is hollowed to its wall too, and what stands on
  its roof is built with it. The CAD scripts have the draft as a number as well.

- **A frozen engine no longer changes the part, and surfaces are tried sooner.** Built
  without an AI model, a part could come out one way in a run that went through and
  another in one whose engine had to be started again half way: one real capture
  fitted 83 % of its scan or 22 %, by chance. A run cut short before its part is
  built now prepares its scan again, up to a minute, and ends as any other. Where
  profiles fit under 60 % of a scan, surfaces laid over the whole of it are tried
  too, as one body and in slabs, and kept where they fit clearly better; until now
  only under 20 %. It can take up to 18 minutes more on such a part. A part made of
  surfaces has no sizes to change, and says so.

- **Automatic surface.** *Automatic surface* on Studio's Surface tab, *Patch
  network* until now, covers a whole scan with smooth patches in one of two ways: by the
  part's edges and rounds, which stay sharp, or evenly over a freeform shape. It
  offers the one that suits the part, with how many patches on a slider and how
  long it takes, before and as it runs. **Stop** ends it within seconds and leaves
  the part as it was. The result stands in the view before you keep it, with a list of the places
  the surface went past, made up or folded: click one to see it. It nearly always
  closes to a solid now; before, much of a part with edges was left out.

- **A part no profile fits is closed more often.** Built without an AI model, such a
  part is covered evenly with patches: of four real scans three closed to a
  solid within the three minutes allowed, with 95.8 to 100.0 % of the scan within
  0.1 mm. Laid out by the edges, as until now, the two tried did not close.

- **Fit a surface: its lines turned, its edges held.** An arrow in the view and a slider
  turn the way the net's lines run; *As the scan runs* finds it. Click an edge of
  the surface and it is held to the face beside it, tangent or touching, with how
  far off it is, in mm and degrees, before you press OK. One click on a region now lays
  the surface at once; *Add a region* takes more.

- **Open surfaces are drawn.** Studio's view shows a surface that is no solid by itself,
  beside the scan and coloured by how far it lies off, as it does a body. Click
  it to thicken it, carry it on, move or check it, or pick several, by Ctrl or a window
  with Shift held, for *Cut and sew*. Before, only its open edges showed.

- **A cylinder, cone or ball by numbers.** *Round by numbers* on Studio's Reference tab
  makes one of the sizes you type, drawn as you type, and *Fit as meant* now makes
  these and not a circle, an axis or a point in their place.

- **A part from a newer version says so.** Opened in an older version of the app, a part with
  features that version does not know is refused with the words to update the
  app, and nothing of it is changed. This holds from this version on.

- **The scan's mesh, edited in Studio.** A *Mesh* tab: fill holes, repair the
  triangles, take off islands, flip, delete what is selected, smooth, a smooth
  brush, reduce, cut, and five that are new: take a feature off (a boss,
  lettering), remesh to even triangles, sharpen an edge the scanner rounded, put an
  open edge right, part the mesh. Each says in
  numbers what it did and is one undo. The scan as opened is kept: the tab and the
  Accuracy panel say which of the two the part is measured against, with a switch,
  and the inspection PDF is always against the scan as opened, and says so. The
  worst places go by the same switch; the engine's own Review reads the edited mesh
  and says that. Strokes of the brush are saved as they rest, against a crash. A long
  remesh stopped keeps what was done before it.
  *Fit the sketch again*, on the Sketch tab, traces a sketch to the scan anew, as
  after a dent there was brushed out; what is built on it follows.

- **A shell with walls of their own.** Under *Walls of their own* in *Shell*, pick the
  floor or a side and give it its thickness, or press *Read the wall off the scan*
  under it: the scan is read over those faces alone. Each stands marked in the view,
  and can follow a parameter.

- **Rib, and a thin wall that follows its line.** *Rib* on Studio's Solid tab fills an
  open line of a sketch down to the part. *Thin wall* is one feature now: change its
  line and the wall goes along. In both, *Read it off the scan* gives the wall's
  thickness at the line and its draft, and for a wall that leans to one side as a
  whole, a press that makes it lean so. When the part is changed and the wall's ends
  no longer reach it, the History says *ends free*, and one press carries them on
  anew. Thin walls made before stay as they are.

- **More to round.** *Round* takes a whole face, the top of a wall closed by one round
  from side to side, and two sets of faces, rounded wherever they meet. *Read the
  radius off the scan* stands under the radius, also once the round is made.

- **More numbers to change in the main window.** A rib's and a thin wall's thickness,
  a shell's walls of their own and the radius of a round between faces stand in the
  part's list of features, for *Change in words* too.

- **Curves in 3D.** *Curve* on Studio's Reference tab reads a line off the scan: through
  places you click, along a sharp edge, a face's rim, where two faces would meet under
  a round, a sketch projected, a tube's middle, or beside another curve. Drag its
  places; its length and how far it lies off the scan stand beside it. A curve leads
  a sweep, a loft, a pattern or a cut. It is no body and is not in the STEP: the CAD
  scripts name it with what it leads. How far it lies beside another curve, and a
  sweep's twist, can be changed on the Features tab too.

- **Sweep and loft do more.** A sweep takes a curve as its path, further sections, one
  or two guides and a twist, and can keep one side up. A loft takes guides, leaves its
  ends square or tangent, and can close on itself. Sections picked out of their order
  and a guide that does not touch the section are pointed out.

- **A pattern along a curve.** *Pattern of features* and *Pattern* stand their copies along
  a curve or a sketch's line, so far apart or evenly to its end. Click a copy to
  leave it out, as in the other patterns.

- **Cut along a curve.** *Split*, *Split a face* and *Cut, keep a side* take a curve that
  lies on the surface or the face.

- **A turned part open on one side makes up less.** Built without an AI model, a
  part turned on a lathe whose inside or end was not scanned is now closed the
  way that adds the least surface no one scanned, and a core seen inside a sleeve
  is part of it. Before, a wall seen for a millimetre could be carried on for 25.
  The log says how much of the surface was made up.

- **Scans no longer laid wrong by their shape.** Aligning several scans by their
  shape alone now and then laid one wrong without a word: a round part turned
  about its axis (Revo's cup, 2 runs in 36), a plate turned over (1 in 36). The
  round one is now left in doubt and offered, or placed by its markers, the
  plate found the right way round, in each of 36 runs.

- **Aligned again, the part goes along.** Once something is modelled in Studio,
  *Align the scan* and the other ways to align turn the part with the scan: it
  fits as before, and one undo takes all of it back. Until now the scan moved and
  the part stayed where it was. *By symmetry* no longer leaves the scan drawn in
  black over the part. A reference the scan was laid on goes along too; one that
  was not stays, and the box says which.

- **The reference beside a part is the engine's.** What *On a CAD part or scan*
  opens is one step of the part's history now, undone and done again like any
  other, and kept in the part's own file. The scan is laid on it closer and sooner. *Compare*
  reads the scan, or the part, against it and shows it in colours. A mesh in
  inches, centimetres or metres is read as such, and the box asks when the sizes
  say so. It tells you too when the reference looks like the part of the other
  hand, and when the scan cannot tell, and which pair of points was clicked
  wrong. Parts saved before open as they were.

- **Axes and directions that say how sure they are.** The axis a region is turned
  about, the direction walls are pulled along and a plane drawn across the view
  now go along when the scan is aligned again, and read closer: within 0.07° on
  every bench scan. Where the scan shows too little, the line is marked *a guess*,
  with how far it may be off and what to add, and so is everything made on it.
  *One axis of all* takes several round elements picked with Shift.

- **Coordinate systems.** *Coordinate system* on Studio's Reference tab names a set
  of axes, at a hole or square to a face, and moves nothing. It stands under
  Reference and in the view, goes along when the part is aligned again, and a
  sketch can stand on it. *Write a STEP* and *Another STEP* write the part in it,
  or in the scanner's own coordinates. The file is read back and held to where the
  part should lie before you get it, and the CAD scripts say so where the STEP
  beside them lies in the scanner's coordinates and not in the part's.

- **A STEP moved onto the scan.** *Move onto the scan* on Studio's Solid tab takes a
  body brought in from a STEP file and moves, turns and resizes its faces until they
  lie on the scan. Each face can be held tight, loosely or left where it is. Every
  face is then held against the scan again and wears the colour of what became of it:
  its row says how far it went, or why it stayed, and which faces still stand off
  because the part has a shape there that the file lacks. It takes some seconds, up to
  two minutes for a hard one, with a Stop. Where the faces cannot all be moved, the box
  offers to leave the ones it breaks at with those beside them.

- **Studio's ribbon in a narrow window.** Groups of tools that do not fit are one button
  each, with their tools in its menu. They were out of sight behind a scrollbar before.

- **Undo after a box opened again and left as it was** no longer takes the whole session
  back with it (Move onto the scan, copies, sewn surfaces and the other tools that try
  their work on the part first).

- **Studio no longer slows the engine down while it waits for it** on a computer that draws
  without a graphics card: long steps took up to twice as long there.

- **A face untrimmed.** *Untrim a face* on the Surface tab makes a surface of its own
  of a face of the body: whole, its holes closed and its sides carried on, or past
  the edges you pick alone. To split, sew or replace a face with.

- **A face replaced, a face split.** *Replace a face* on Studio's Modify tab makes
  a flat roof the dome fitted to the scan there, in one step that holds when
  the walls below it change. *Split a face* parts a face along a sketch, a surface
  or a plane, so that one half can be moved or leaned alone. Both stand beside a
  face picked in the view too.

- **A pattern of features is one step.** What Studio's *Pattern of features* makes
  stands in the History as one feature now, not seven, and is made at once.
  Double-click it to have its copies on the part again: click one to leave it out
  or bring it back, change how many. The view shows the pattern as soon as it is
  made, which it did not. In the CAD scripts it comes into FreeCAD and Fusion as
  its body, copies left out of a pattern are no longer drawn, and a step made on a
  body that is not in the script is named instead of written.

- **The pieces of a cut shown before one is kept.** *Cut and sew* and *Cut, keep a
  side* draw every piece the cut makes, those that stay in colour, and you click
  any of them to keep it or drop it, several if you like. Surfaces are sewn over
  gaps up to a length you type, and it says how many were joined, the widest gap
  and what is still open. *Fill an opening* can draw its patch from the edges
  alone where the scan shows nothing, and takes any number of edges then.
  *Offset the body* takes a surface too. Cancel and Stop are heard in the middle of
  the work, and take back what was made so far.

- **A large mesh turns on a slow card.** On the cleanup page, where the graphics
  card cannot keep up, a mesh of millions of triangles is drawn coarser while
  you turn it, and whole as soon as you stop. Drawn by software alone, 4.4
  million triangles went from 2 pictures a second to over 30. What you select,
  measure and save is the whole mesh; on a card that keeps up nothing changes.

- **Holes where markers were.** Where a scan comes with its marker file, *Remove
  marker dots* now fills the round holes Revo Scan leaves in place of the
  markers, and a mesh's hole is called a marker's by that file, no longer by its
  shape alone: bores and gaps of a marker's size are not taken for one.

- **LAZ point clouds.** A compressed LAS opens as a LAS does, everywhere a scan
  is dropped, picked or uploaded: point formats 0 to 3, 6 and 7, COPC files
  among them. A damaged file is refused, the reason shown before it runs; one
  cut off gives the points that are whole, and says how many. Points with near
  infrared or waveforms are still to be saved as LAS first, and the app says so.

- **Whole in FreeCAD and Fusion.** What the FreeCAD macro and the Fusion script
  cannot build, a thread, a freeform body, in Fusion a helical gear, now comes in
  as the body it made, at its place in the history, and the steps after it are
  built on that; the script says which they are. Get the Fusion add-in again from
  Help › Guide: the one you have refuses such a part. Not yet run in Fusion itself.

- **A cut with no body named is cut in the CAD scripts too.** Left empty in Studio,
  such a cut or join was made on what it met, but stood as a loose body in the
  FreeCAD, Fusion and SOLIDWORKS scripts.

- **A STEP with what you choose in it.** *Another STEP* under More files
  (Engineer) and *Write a STEP* on Studio's Inspect tab: which bodies, solids or
  their surfaces alone, AP214 or AP242, with or without names and colours, in
  millimetres or inches. The part's own files stay as they are.

- **Studio's panels where you want them.** Objects and History, the tool's box,
  and Accuracy and Shape are dragged by their heads to the left or the right,
  or into a window of their own for a second screen. The small button in each
  head does the same from a menu. The arrangement is kept; *Usual arrangement*
  at the window's foot puts everything back.

- **A sketch changed keeps its body whole.** A line or a circle drawn across a
  sketch the part is made of could leave the body one piece of it: after *Update
  the part*, *Check the part* or a live try the rest was gone. The features made
  on the sketch now take both pieces.

- **One Undo for one tool.** A round or an extrude dragged to several sizes before
  *OK* took as many Undos; it is one step now.

- **Fractions in inches.** Typing 1/8 in a number box gives an eighth; it was
  taken as 18.

- **The part's own shape.** *Shape* on Studio's Inspect tab opens a panel down
  the right, beside the accuracy one: how the part bends, stripes and a room
  mirrored in it, how its faces meet at each edge (touching, tangent, bending
  alike, with the angle), what a mould would catch on in red, and how thick its
  walls are, with the thin places listed to click.

- **Shell and Thicken read the wall off the scan.** A press under the thickness
  finds the walls the scan has, how much they spread, and the round value to use.

- **Holes by their screw.** *Screw hole* on Studio's Solid tab makes a plain,
  counterbored, countersunk or tapped hole with the sizes of the screw you
  choose. *Find them on the scan* reads every hole the scan has, its head with
  it, and makes them all at once. Each stands in the History as one thing, named
  by its screw.

- **One part in several sizes.** *Variants* on Studio's Solid tab has the part's
  parameters as a table with a column for each variant, M6, M8, M10. It builds
  one after the other and saves a STEP of each under its name, an STL too where
  you want one; the part itself stays as it is.

- **Ribs and thin walls.** *Thin wall* on the Solid tab puts a wall along an open
  line of a sketch: as thick as you say, a distance high or until it meets the
  part, with draft, its ends carried on to the walls beside it.
- **Leaning walls on stepped parts, and round corners inside a cover.** A cast
  part built in several levels now has its walls leaned as the scan shows them,
  level by level. A hollow cover gets the rounds its inside has, also where its
  outside is sharp.
- **Gears in the CAD scripts.** The FreeCAD macro draws a gear's teeth now,
  helical ones too. The Fusion script and add-in and the SOLIDWORKS macro draw a
  spur gear. A helical one comes into Fusion as its body; the SOLIDWORKS macro
  names it, to be made by hand.
- **Threaded and hollow parts are done sooner.** Saying where each face comes
  from took most of a threaded part's run and is done in seconds now, and
  a part with many sketches is rebuilt once for its dimensions instead of once a
  sketch. A bench bolt takes 4 minutes instead of 10, a hollow housing just over
  3 instead of 5.
- **Parts with free curves are drawn as half too.** A sketch whose curve runs
  over the part's mirror plane, or whose arc crosses it twice, is cut there and
  mirrored like the others, so its sizes are one side's.
- **Modelled against a CAD part.** Studio's *On a CAD part or scan*, under
  *Scan*, takes a STEP file, or another scan, as a reference that is no part of
  what you build, and lays your scan on it: by best fit, by three or more pairs
  of points clicked on both, or by three of its faces as datums. The box says
  how much of the scan then lies within the tolerance.
- **Each thing shown as you like it, and two views.** In Studio's *Objects* a
  row's menu has *How it looks*: a colour and a see-through slider, a body
  shaded with or without its edges or as edges alone, the scan as points, wire,
  shaded smooth or flat, by region, by curvature or by deviation. *This alone*
  hides all else until *All back*. *Two views* stand side by side and turn as
  one, each with its own looks. *Views* keeps what is shown, and where from, by
  a name; the window is as you left it when the part is opened again.
- **Measured between any two things, and kept.** Studio's *Measure* takes any
  two you click: a face, an edge, a corner, a fitted element, a point of the
  scan. It gives the distance, the angle and the diameters, on the part and on
  the scan side by side, the scan's with its ±. *Pin it* keeps a reading as a
  tag in the view and a row under *Objects*: it is read again when the part
  changes, and stands in the inspection PDF.

- **Your own keys for Studio's tools.** Settings, 3D view gives any tool a
  letter, alone or with Shift; it stands in the tool's tip, in Studio's Keys and
  under Help, Keyboard, and an open Studio window has it as soon as it is saved.

- **"Where is it here?"** Under Help, and in Studio's menu: what Design X and
  QuickSurface call a command, and where it is in this app, or that it is still
  to come. Studio's search (Ctrl+K) finds a tool by their names too.

- **Holes, pockets and bosses repeated.** *Pattern of features* on Studio's Solid
  tab repeats a feature with what is made on it round an axis, in a row or a
  grid. The copies are drawn first, each with a number: click one to leave it
  out. A copy the scan does not show is red. *Count them on the scan* reads how
  many there are, and *Repeats round an axis* has *Make the pattern* under its
  answer.

- **The History does more.** Drag a feature to another place, or move it with
  Alt and an arrow; the engine's reason is said where it cannot go. Shift +
  click takes several, and *Group* folds them away under a name. Rest on a
  feature to see what it is made on and what is made on it; its menu lists them.
  *Hold the rebuild* lets sizes, order and parameters wait and builds them once.
  *Copy to a face* copies a feature with its sketch and what is made on it to
  another flat face, turned as you say, each copy edited apart. A feature that
  failed opens with why, at the field it is about where that is known.

- **A sketch shows what holds it, and is sized in one go.** In the sketch editor,
  the main window's and Studio's, pieces that can still move, pieces only the
  scan holds, pieces fully held and pieces held too much each have their own
  colour, with the count in the bar. The relations they nearly have stand as
  faint marks on the sheet to click. *Size it all* puts on every size that is
  missing, round where the scan cannot tell it from that: those are marked ≈ and
  listed in the report. Beside a dimension stand its measured, round and
  standard numbers; Tab steps through them.

- **Surfaces closed into a solid by hand.** Studio's *Surface* tab has *Cut and
  sew*: surfaces fitted to the scan are carried on until they cross, each cut by
  the others with the piece you choose kept, then sewn, a solid where no edge
  stays open; else it says how many are, and shows them in red. *Fill an
  opening* closes one with a patch, and *Cut, keep a side* cuts a body with a
  surface, you clicking the side to keep.
- **How well what you fitted is known.** In Studio a cylinder or a ball fitted
  to the scan has its own ± beside its diameter, and a dimension between fitted
  elements has one in its answer: from the scatter of the points, how much was
  seen, and the scanner's error by its last check. A limit that ± reaches over
  is said to be one that cannot be told.
- **Aligning by symmetry takes seconds.** In Studio's *Align the scan*, *By
  symmetry* now finds the plane itself on a scan with triangles: 2 s on a
  bracket where it was still looking after two and a half minutes. It says how
  much of the scan finds its mirror image and how far off, and draws the plane.
  *A line* takes an edge too: a straight one of the part, or one of the scan
  where two flat regions meet.
- **The region slider answers at once on a large scan.** The colours a cut will
  give, about, show in under half a second on the two scans of 400,000
  triangles tried; the exact regions follow in 2 to 5 s, and moving the slider
  again gives up the cut under way.
- **A region is split along a line.** Pick a region, press *Split* with nothing
  selected, and drag a line across it.
- **A box from one click, and rounds with every region.** *Simple solid* takes a
  flat face: the box it belongs to, or, from a pocket's floor, the pocket.
  *Every region* now ends with the rounds and chamfers along the part's edges,
  one size a feature, and weighs a plain box with them as its first shape.
- **A click on the scan takes its region again.** In Studio it stopped doing so
  0.7 s after the regions had changed.
- **Studio is quicker on a scan of millions of triangles.** On one of 4.36
  million a feature is built and measured in 1 to 2 s, where it took 15 to 18,
  and undone as fast. The first one after opening can still take 10 s. A scan
  that takes long to save is saved in a pause, or after two minutes of changes.
- **Your tolerance counts on the way too.** With another than 0.1 mm, the
  built-in route chose between ways to build a part by its fit at 0.1 mm, and
  Studio showed that share. Both now count at the tolerance you gave. The final
  report always did.
- **A copy to send.** *More files* has a line for one file with the part in 3D,
  its deviation colours, the verdict and its numbers. Whoever gets it opens it
  in a browser: no app and no internet needed. Nothing is uploaded; you send
  the file yourself. Under 10 MB, also for a large part.
- **Several parts in one print, and a picture of the job.** The Print window
  takes how many you want, and other parts of the same group, on one plate.
  Once sliced, the job is shown as it will be printed, supports in orange,
  before you send it.
- **Printing with QIDI Studio.** The Print window slices with it too, with the
  printers, processes and filaments you have set up in it (Windows).
- **Scans in feet and metres.** Both are in the list of the file's units now, a
  file that says it is in feet is read so, and a length can be typed as `5 ft` or
  `0.2 m`.
- **Hexagons are read off a clean scan.** Six flats round one axis, a nut's
  shape or a key's socket, are listed under *Scan faces* as one hexagon with
  its size across flats, to make with a click.
- **From scanner to inspection report, nothing clicked.** Choose a measuring
  plan before *Scan with Revo Scan* and the scan is measured by it as it lands.
  Or give the plan a name in *Measuring plans*: every new scan Revo Scan has
  under that name is measured by itself, one after another. A plan that stops
  at a part that does not pass keeps the next ones waiting (Engineer).
- **Your first scan, step by step.** Eight steps from warming up to taking the
  scan into the app, each shown on a recorded scan played back, so it can be
  practised with no scanner. A scan of your own can be played back too.
- **Your AI agent sees your scanner's scans.** Over MCP it can list what Revo
  Scan has made (`scan2cad_scans`) and model, build or clean one of them,
  nothing looked for on disk. It cannot start the scanner.
- **Scan one part after another.** After *Scan with Revo Scan*, press *Keep
  taking scans*: every scan made there is taken in by itself and waits its
  turn, while you scan the next. Scans made before can be ticked and taken the
  same way, *Each a part of its own* (Engineer).
- **How far your measuring can be trusted, on your own part.** A measuring plan
  can hold a repeatability study (gauge R&R): the same parts scanned several
  times by several people. For each point and size it shows how much of the
  tolerance the scatter alone takes, from repeat and from person. Over 30 % is
  not fit for that dimension, and the reports after it say so (Engineer).
- **What a scan still lacks, before you put the scanner down.** Each scan
  Revo Scan makes is read as it lands: a side not seen, a surface that reads
  noisy, holes not seen to their ends. Give the CAD part's STEP and the faces
  no scan has seen yet are named and shown.
- **Where the marker dots go, before you scan.** *Where do the markers go?*
  takes the part's sizes or its STEP and says how many dots, how far apart, and
  whether they go on the part, on a mat or on a frame round it, with a picture
  to work from.
- **A part measured warm is checked at 20 °C.** Type its temperature and its
  material: the check against its CAD part brings the scan back to 20 °C, where
  a drawing has its sizes, and the report says by how much. What that leaves
  open counts in each size's ±: a size it could turn either way "cannot be
  told", not pass or fail (Engineer).
- **A mat's or a fixture's markers kept by name.** *Keep its markers…* under a
  scan, take away a marker that came off and set the origin on the others.
  Scans made on it later are placed on it by themselves, to clean or to model
  (Engineer).
- **A fault report to send** when the scanner, tracking or a scan fails: one
  text file you read first. No scan in it, names and serial number only when
  ticked, and the app sends nothing.
- **Fuse a place of a scan finer than the rest.** Under a Revo Scan scan,
  *Finer in a place*: click it on the scan, and *Fuse again* makes the points
  dense there and leaves the rest as light as asked (Engineer).
- **A Revo Scan point cloud is known by its file as a raw capture.** With "Clean
  the scan before modelling" on, it takes the whole cleaning, also where only
  a few specks stand apart from the part. The setting stays off by default.
- **No more skins over a hole pattern's holes.** The tool that cuts them could
  stop a thousandth of a millimetre short of the part's face, or less, and
  each hole was closed in the STEP and the STL, though every size was right. A
  hole that goes through now runs half a millimetre past the face it comes out
  at, less where something stands behind it; a blind one keeps the depth the
  scan shows, where a single drilled hole used to go 0.6 mm deeper. The same
  for holes and cones cut from a face you pick, on a flange under its boss
  too, for pockets with leaning walls, and for a wide turned head on its neck.
- **A blind hole is not cut through, also over a thin floor.** Where the part's
  outline was read below a leaning hole's mouth, that hole went right through
  the base, and one over a floor of 0.4 mm did too. Such a hole is drilled as
  deep as the scan shows, along its own axis: leaning holes side by side, a
  counterbore, and two blind holes back to back are each read by themselves. A
  part with a hole on one side alone is not made as half and its mirror.
- **A wall too thin to be made is found, mended and shown.** At the end of
  every run, with an AI model or without, the part is looked over for walls
  under 0.05 mm. Where a cut stopped short, it is carried on past the face.
  What is left is in the report, keeps the part from being called a good match,
  and *Show me where* goes to it first. In Studio's parts it is shown, not mended.
  A foil made as thin as that is the part, and is not called one.
- **A part made from a cleanup is not fitted to what the cleanup made up.** The
  sides and wide holes its mesh drew across, amber in the view, are left open
  in the copy the part is modelled from, and the report says how much. The
  mesh you save stays closed.
- **Your own AI agent answers what a cleanup is unsure of.** `scan2cad_clean`
  lists the places, settles each with *keep* or *take*, and opens the cleanup of
  a part that waits for them; with the last one the part is built. A place the
  cleanup has no button for is settled by your own selection too: once it is
  gone, or back, the waiting part goes on by itself.
- **A Revo Scan scan is fused again on the graphics card in an installed app
  too.** The program that does it on an NVIDIA card (GTX 16, RTX 20 and newer)
  comes with the installers now, 0.2 MB of it and nothing of NVIDIA's. Settings
  → Add-ons → *Fuse scans again on* chooses Auto, the graphics card or the
  processor, and says which card was found, or why none. On Auto, a computer
  without one, or a card that fails, uses the processor: slower, the same scan.
- **Clean the points as scanned.** Where a Revo Scan project keeps its points
  from before fusion, a scan's row can take those to the cleanup, for this
  app's own handling of doubled layers and markers (Engineer). They are mostly
  fewer than the fused scan has.
- **A new Revo Scan whose projects this app does not know is said to be one,**
  in place of its scans quietly missing.
- **Half-size full-field scans are fused better.** Their frames are stored
  tenths of a millimetre apart. *Fuse again* now places them on each other
  first: on five real scans they lie 4 to 45 % nearer each other, and the
  scan nearer Revo Scan's own. It stays coarser than the other modes.
- **Check its frames finds a full-field frame that slid along a flat face.**
  Most of what such a frame sees is flat, so it still lay on the others'
  surface and was passed. The check now looks at its edges and its markers
  too, and proposes to place it again.
- **An AI app you already have, in place of an API key.** The first-run window
  and Settings → AI model find Claude Code, Claude Desktop and Codex on this
  computer, each with a **Connect** button that uses the agent's own command,
  and say "Ready" once it works; **Disconnect** takes it out again. A scan
  waiting for your agent shows who is at it, each step and the 30 minutes it
  waits, with **Open in Codex** or **Copy the request**, and "Go on without
  it". A part that failed for want of a key can be given to your agent. It
  runs on your own plan with its maker and uses up that plan's limits; what it
  reads of a scan goes to that maker.
- **Delete for good.** Settings → Storage lists what is in the trash: bring a
  part back, or delete one or all of them at once instead of after a week. The
  copies the engine kept of its last scans, for up to two weeks, go with it;
  until now a deleted part's scan could outlive it there.
- **Ollama's cloud models are no longer called local.** One whose name ends in
  "cloud" runs on Ollama's servers: it is marked in Settings, asked about
  before a run as other models that may cost money are, and never stands in for
  a model on this computer unasked.
- **The note before the engine starts names all that an AI model reads:** the
  part's name, your description and your hints too. And the app no longer has
  spelling dictionaries fetched from Google (Windows and Linux).
- **Cleaning: with the tools on the mesh, the line under the view counts its
  triangles,** with the mesh's size, not the points.
- **Cleaning: a change to the mesh no longer makes every step again.** The mesh
  is kept as each of its last few states: a new step is made on the one before
  it, and Undo and Redo bring one back without the engine. On a mesh of 2.4
  million triangles a stroke of Smooth took 49 seconds in place
  of 99, and Undo 10 in place of 104.
- **Cleaning: a face of the mesh made flat or round** (Engineer). For putty, a
  label or a dent: select the face, press **Flat or round**, and it is laid on
  the plane or the cylinder that fits it. The step says how far that moved it,
  and says so where it is more than half of ±0.1 mm.
- **Cleaning: a side not scanned, from the part's other side** (Engineer). For a
  part that is its own mirror image, "Sides not scanned" under Mesh brings the
  other side across the middle, found by the app or laid by hand with the
  cutting plane, only where there is no scan. What it brings is marked as made
  up and counted in the report. A hole of one side alone stays open. Tried on
  made-up parts; on a scan with thin walls it may bring nothing.
- **Cleaning: the 3MF has its colours:** the points' own, amber where the mesh is
  made up, or the scan's picture.
- **Cleaning: kept lists put right.** A kept list of steps can be deleted; in
  Simple, **Go back to…** brings one back; and in Engineer Compare sets one
  beside the steps as they are, with the line to drag.
- **Cleaning: many cleanups in one table.** Select them in the list and press
  **Results as CSV**: points in and out, what each step took, the holes, what was
  made up, the mesh and what the one press was unsure of, a line each.
- **Cleaning: a selection can be made in as many steps as you like.** Past 200
  grown, shrunk, added or taken away one on another it was refused.
- **Cleaning: a long brush stroke is quick on a large scan.** It is looked
  through once, however many places it was painted at; before, once for each.
  Damaged or made-up LAS, OBJ, text and cleanup files are refused sooner, and
  no more memory is asked for than their size can need (AUDIT C8, F7 to F10).
- **An old update list no longer passes for the latest.** The signed list the
  app checks for updates says until when it holds. When nothing newer is in one
  past that day, the app says that a newer version may be out, instead of "Up
  to date". Installed older versions read the new lists as before.
- **Installers with proof of where they were built.** GitHub signs that each
  installer came from this repository's own build, at its commit; anyone can
  check it with `gh attestation verify`.
- **A splined shaft whose body ends at the teeth's root is built as one.** With
  nothing outside the root to clear away, its teeth were left to the profiles,
  and came out with their sides off.
- **A scan fused here says it is a trial.** Where the app puts a scan together
  itself from the scanner's saved frames, the window, the report, the
  inspection PDF and its data files say so beside the verdict, until that has
  been shown to be accurate on an object of known size. The record beside the
  reports has it too, and the scanner's temperature at the scan where it was read.
- **Slots among *All features* of a checked scan.** A slot, or a key of that
  shape, is found on the CAD part and read off the scan as one thing: its width,
  its length over the round ends and how far its middle is off, each with its own
  ±. + puts the width and the length on the list with the limits typed.
- **Fits held to what was meant.** *Fit as meant* on Studio's Reference tab
  takes faces of the scan and says what they nearly keep: one direction, one
  size, one axis, a bolt circle evenly spaced, one plane, the zero point. Beside
  each size stand the round and the standard numbers near it, "6.6 · M6
  clearance". Each has how far off it is in the scan's own scatter; what the scan
  cannot tell from exact is ticked. The fits are drawn over the scan first, with
  how far each face then lies off, and OK makes them all in one step.
- **The sketch editor draws more, and changes what is drawn.** Slot, polygon,
  ellipse and text; mirror, offset, a row, copies round a point, extend, split
  and chamfer of the pieces picked, in a window too. *Trace* takes a stroke along
  the scan's cut and puts a line, an arc or a curve on just that stretch, or a
  circle, a rectangle, a slot or a hexagon where it goes all the way round. In
  Studio *Part's edges* takes in edges of the part. And Done in Studio no longer
  moves a sketch by joining ends that only lay near each other.
- **Sketches go to CAD with their relations and sizes.** The FreeCAD macro, the
  Fusion script and add-in and the SOLIDWORKS macro now hold a sketch's pieces as
  the part does, with sizes tied to the parameters; what a program refuses is named
  and its pieces are held where they lie. Run in FreeCAD; not yet in the other two.
- **A smooth surface through a region, seen as you set it.** Studio's *Fit a
  surface* draws the net on the scan with how far it lies off as you move two
  sliders or drag how far it reaches.
- **Patch networks drawn on the scan.** With *Draw a patch network* you click curves
  along the scan in Studio: each region they close is filled at once, and points,
  curves, creases and spans are changed in the view.
- **Studio at 1000 px wide:** a tool's box now opens over the lists where the accuracy
  panel is open, so that the part stays in view. A box that makes several things
  leaves none of them where one fails.
- **How far the scan is off, while you drag.** *Accuracy* at the foot of Studio
  opens a panel that stays open: the share within the tolerance, a histogram,
  the worst places, and the scan in its colours over the part. As you drag an
  extrude, a revolve or a round, the colours and the figure follow at once; when
  you let go, the engine's own figure takes their place. The tolerance and the
  range are typed or dragged on the colour bar, and "Only what I am working on"
  leaves out the rest.
- **Several things picked at once in Studio, and only the kind you mean.** A
  row of small pictures at the foot of the view says what a click takes: scan
  points, regions, elements, sketches, faces, edges, corners or bodies. Shift
  and a drag draw a window, to the right for what lies in it, to the left for
  what it touches too; Ctrl adds one more. A second click in the same place, or
  the button held, lists all that lies under the pointer, so that a region under
  the part is picked without hiding the part. An edge widens to its tangent
  chain or its loop, a face to every face of its feature. What is picked goes to
  one Round, one Chamfer, one Move or one Delete.
- **Photos of the part, for the AI model.** Give up to eight with a scan, in
  *New scan*, in the look at it before it runs, or with a change asked for, in
  Studio too: by drop, paste or picking a file. Each says what it shows: the
  part as it was scanned, before it broke or one like it, or a side the scan
  missed. A photo tells the model what is there where the scan saw nothing, a
  lug that broke off or a pocket underneath, never how big it is, and what
  was made from one is listed as inferred, with the photo. The page says
  before a run where the photos go: with a model in the cloud, to its
  provider. Place, time and camera are taken out of the file before it is
  kept. JPEG, PNG and WebP; an iPhone's HEIC is refused, with the way round.
  Neither the built-in route nor a model without vision looks at them, and
  the page says so. Also on the command line (`--photo`), over HTTP and MCP,
  and from the inbox.
- **A flat part turned over can be added to.** A scan of a plate's other side
  shares only its rim with the first, which does not hold its thickness: it
  was refused and gone. Now it waits under the part: type what your calipers
  read across it, or click the same places on the new scan and on the part,
  side by side. The size is told as the calipers' or the picking's, never as
  one the scans measured. `scan2cad add --across` and MCP too.
- **Scan this again.** Where a part and its scan part company because the scan
  is missing, thin or noisy there, and not because the model is wrong, the place is listed,
  shown on the part, with the side to scan it from and what helps. A scan of
  those places is added as any is, or comes from your scanner's program by
  one press, and only what was lacking is taken from it. A place over
  tolerance that is the scan's fault says so, in place of asking for a change.
- **Small gears come out right.** A whole gear with few teeth was read partly
  below its base circle, where there is no involute, and got the wrong
  pressure angle: one of 18 teeth at 20° was built at 25°. It now gets its
  own module and angle.
- **A splined shaft is no longer built as a gear,** but as one tooth, straight
  or curved, patterned round its body.
- **The angle check leaves out a gear's own flats and the teeth made whole.**
  The small flats at the foot of its teeth, and a tooth the app made where the
  scan has none, are no faces of the scan. The report says how many were left
  out; every other face is held to ±0.5° as before.
- **A check that "cannot be told" is said so everywhere.** The command line and
  an AI agent's tools called a scan checked against its CAD part "not done"
  when the scanner's own error leaves its verdict open. They now say *pass*,
  *fail* or *cannot be told*, the last with its reason, and `--json` has the
  word as `check`.
- **Straightness, true position and run-out, in Studio.** *Dimension* on the
  Reference tab measures them: a hole's position from up to three datums and
  the place the drawing gives, how straight an axis or a face is, and the
  circular or total run-out about an axis. Where the scan did not show enough
  of the part, the value is the least it can be and the limit "cannot be
  told", never a pass. Straightness and run-out have the scan's own noise in
  them, and say so. A part with one of these in it does not open in an earlier
  version of the app.
- **The scan laid by its drawing, in Studio.** Two more tools on the Scan tab:
  *On reference points*, where the drawing gives the places of balls, circles
  or points, and *Zero, Z and X by hand*.
- **A slot fitted, and a caliper, in Studio.** Two more tools on the Reference
  tab. *Fit a slot*: click the wall of a slot with round ends, or of a key that
  shape, and its length, width and middle are read; *Dimension* can hold each
  to a limit. *Caliper* reads a width at one spot of
  the scan, over a wall or across a gap, with nothing fitted first; with too
  few points under a jaw it says the width is only a bound. A part with one of
  these in it does not open in an earlier version of the app.
- **Studio: Extend.** A surface is carried on past its open edges by a
  distance, straight or as it bends there, so that surfaces made short of one
  another meet, to be split by each other and combined (*Surface › Extend*).
  Click the edges in the view, or *Loop* for the whole rim: the open edges of
  a surface are drawn there in red now. How far it goes on can be changed in
  the tree afterwards.
- **Studio: four more ways to construct.** The mean of several planes, a line
  parallel to another through a point, and the scan's furthest point along a
  direction, or a plane there. Each follows what it was made from, in the
  Construct box and by the clicks of *Plane by…*, *Line by…*, *Point by…*. A part with
  one of these in it, or with an Extend, does not open in an earlier version of
  the app.
- **A patch network's time limit counts laying out the scan too,** which on a
  large scan takes longer than the patches. Past the limit it now ends.
- **The command line and an AI agent save the record behind a report too.** It
  is a JSON file, which they read and then could not write: a run ended with
  an error once its part was built.
- **The engine is Banana Scan 0.16.0 (`dd93f98`).** It lays whole parts and
  mirrored ones on a reference the right way, and turns an STL of a real part
  to CAD in its own window.
- **The engine was Banana Scan `a37e1fa` before that.** The above is in it, with slots and
  the virtual caliper, since `7d8cde7` curves, ribs, walls of a thickness each, a
  reference beside the part, a STEP body moved onto its scan and shorter waits on
  scans of millions of triangles, and since `365280f` what a surface, a face, a pattern and an
  alignment can do by themselves; its wall thickness and deviation share one search tree,
  with the same readings. What a flatness, a profile and the deviation's fit
  read is now the very points the surface was fitted on, so these can shift a
  little.
- **Another scan can be added to a cleanup already begun:** the underside,
  say, scanned afterwards. Drop it on the cleanup, or press "Add a scan" in its
  list of scans: it is read, placed on the scans there and merged with them.
  Where the place is not sure it is left out, and the page asks. What you did
  before is left alone. A scan can also be taken out again, and renamed; Undo
  takes back each of these.
- **Split off:** select a part of a scan and keep it by itself, where it lies:
  as a scan of the same cleanup, or as a cleanup of its own. The Files stage
  saves each scan of a cleanup by itself.
- **The holes of a mesh are walked one by one:** all of them are listed, not
  the first thirty. Next and Previous, or a click on a line, turn the view to a
  hole. Each is filled with its own patch or left open on purpose, which the
  report says and no later filling undoes; one that was filled can be opened
  again.
- **Before and after, by a line to drag:** Compare, "by a line to drag", shows
  the scan as read on its left and as it is now on its right, the mesh
  included. In Simple, "Tidy it up" opens with the line in the middle. "Colour
  by: how far it moved" shows what smoothing did to the points, and "Mesh in:
  how far off the points" what meshing did.
- **Measure while you clean:** a distance, an angle or a circle, clicked on the
  points or on the mesh of a cleanup, with Measure on the strip (its key is D).
- **The slice at the cutting plane, seen flat (Engineer):** the thin slab of
  points there, each scan in its colour and the mesh as a line, in a small box
  beside the view. Doubled layers, the gap between two scans and a wall's
  thickness are seen at once, and measured with a click.
- **Select what is alike (Engineer):** click a place, and the points of like
  colour or intensity, as rough, or facing the same way are selected, joined to
  it or wherever they are, with a slider for how alike. And "Select within … mm
  of it" in the cutting plane's box, for what is left of a table or for one
  face.
- **The mesh made to fit, to print (Engineer):** new mesh steps give it a
  clearance, hollow it to a wall, stretch it at a cut, lengthen a part that
  repeats, resize a round hole or boss the engine finds, and cut away or join
  another body (a STEP file, or a light STL). Each is undone like the others.
- **A copy at another scale (Engineer):** a file of its own beside the mesh,
  its walls kept thick enough to print, its scale in its name. Taken in as a
  scan, even renamed, the part says it is a copy and at what scale.
- **Each finding of "Check the scan" has its step (Engineer):** the base, the
  loose pieces, the doubled layers, the dots, the stray points and the noise
  each stand on a line with the step that mends it as a button, its numbers
  filled in. "Tidy it up" still does them all.
- **After the points change, the cleanup page shows the points,** not the mesh
  made before the change.
- **A symmetric part keeps its numbers to change.** A part the built-in route
  drew as half and its mirror ended with no sketch dimensions and no
  parameters: the half lost its joined corners, came apart once it was
  dimensioned, and everything was taken back. The half now keeps the corners
  and directions it had and is held on a centreline, so a size changed moves
  both sides alike, and its sizes are the half's (40 mm from the middle for a
  plate 80 mm wide). A dimension the part will not build on is left off on
  its own, and where only the dimensions or only the parameters would spoil
  the fit, the other is kept.
- **Holes in a pattern stay through when a part is made thicker.** Built without
  an AI model, a plate's holes kept the depth they were made with, so a
  greater thickness left them blind. They now go as deep as the plate, or the
  step of a stacked part, they were cut through. Parts already built keep
  theirs until they are run again.
- **No paid AI model runs without your word.** Where nobody pressed a button (a
  scan from the inbox or the file manager, a part still waiting when the app
  was closed, a model changed since), the part waits in the list with the
  model's name, to be built with it or by the built-in route, one at a time or
  all at once, while the other parts go on. Where you start a part yourself,
  the model is named beside the button, a second opinion and a fallback too.
- **The report follows the unit you set.** After switching between millimetres
  and inches, the report shown with a part is in the new unit. The files made
  with the part stay as they were.
- **A run outlives more than one freeze of the engine.** It goes on from its
  last save up to three times, where the second freeze used to end it. After
  the first, the engine runs without the part of the browser that freezes it,
  until the app is started again: some steps, smoothing above all, then take
  up to twice as long. With an AI model, up to three turns may be paid again
  each time.
- **A comparison the engine cannot finish no longer costs the part.** On a part
  of very many triangles, comparing it with the scan point by point, for the
  colours on the results page, could hold the engine until it was closed, each
  time anew, and the run ended without its part. Now it is left out after the
  first time, the results say so, and the part is finished without the colours
  and what is read from them.
- **Regions: the scan cut into its faces, in Studio.** A *Regions* tab cuts the
  whole scan into regions with one slider, each in a colour and named by what
  it is: flat, round, cone, ball, ring, pulled, turned or free, with its size,
  its noise and the regions beside it. Merge them, split them, make one from a
  selection, add to one or take from it, grow, shrink, rename them or say
  their kind. They are kept with the part, and a later run of the app reads
  the ones you corrected in place of its own; with none corrected it builds
  what it did before. Where the part then fits the scan less well than the one
  you corrected them on, the run says so.
- **Selecting on the scan in Studio.** Flood (a click takes the face up to its
  edges, the wheel sets the angle), brush, rectangle, lasso, polygon and
  piece, as on the cleanup page. *Fit a plane* and the other fits take what is
  selected.
- **A region can be picked everywhere.** A click on one offers what its kind
  suggests (a plane, a sketch on it, a cylinder, an axis, a hole, a surface),
  and the tools that ask for a plane, an axis or a part of the scan take one.
- **From regions to a feature in one box.** *Extrude*, *Revolve*, *Pipe*,
  *Loft* and *Simple solid* on the Solid tab: pick the faces on the scan, and
  the direction, the sketch, both ends and add or cut are found and built at
  once, to be held against the scan before OK. What is left are ordinary
  sketches and features; one Undo takes the lot back. *Every region* goes over
  the whole scan with these by itself, keeps each feature the part fits the scan
  better by, stops when told, and lists the regions the part does not go over.
- **Aligning the scan in one box.** *Align* on Studio's Main tab: a flat face, a
  line and a zero point, and the scan turns as each is picked. Also at once,
  by symmetry, or back to how it was scanned.
- **A sketch from the scan, dragged.** *Sketch from the scan's cut* has an arrow
  in the view that drags the cut through the part, a cut through an axis with
  its angle dragged, a band's outline or several levels on one sheet, a
  detail slider, and takes a flat region as its plane.
- **More ways to a plane, a line and a point.** The Reference tab lists each way
  with what it takes. New: the axis a region is turned about, the direction
  walls are pulled along, the mean of several planes, the scan's furthest
  point along a direction, a plane from a line drawn across the view, a line
  parallel to another. Two planes picked with Shift offer their mid-plane and
  the line where they meet.
- **What the engine would not do, counted.** Help, *Refusals* (Engineer) lists
  every step in Studio the engine refused or could not build, over all your
  parts: which operation, on which part, with its fields, the engine's words
  and how long it took, the ones that fail most first, and all of them as a
  CSV. It is kept beside your parts and sent nowhere.
- **A part built without an AI model is no longer lost to a frozen engine.**
  It is saved as soon as it is built, as an AI model's part already was, so
  an engine that stops answering in the last checks costs those checks, not
  the part. It was built again from the start, and could come out worse.
- **One press from a raw capture to its STEP.** With "Clean the scan before
  modelling" on (Settings › Pipeline, still off unless chosen), a scan for CAD
  that has its table, marker blocks or a clamp in it, comes in several scans,
  or was fused from its scanner's frames now gets the whole of Clean a scan
  first, then is modelled, in one job: from New scan, the inbox and the
  command line alike. The part says what was taken ("Cleaned first: 81 % of
  the points taken away"). "Open the cleanup" shows it; change it there, press
  "Build the part again", and the part before is kept as a version. Where the
  cleanup is unsure of something it took, the part waits for you: "Open the
  cleanup" asks one place at a time, and the last answer builds the part.
- **A turned part on a rough scan is found as one** without an AI model. It is
  told by its sides all facing one axis, and a rough mesh's normals miss it by
  a few degrees each: they are now averaged over a small patch where they do
  not meet as read. A part that was found before, or is not turned, is built
  as it was.
- **A part cleaned off its table is no longer too tall.** The last ring of
  table points round its foot stayed with it, and the mesh flared out there: a
  plate 8 mm thick came out 9.6 mm. The ring now goes, told by which way its
  points face. A scan without normals keeps it.
- **A finished mesh is no longer cut as if marker blocks stood round it.**
  "Clean the scan before modelling" took 41 % of the triangles of a clean CAD
  export, and some of two other finished meshes. What is joined to the part by
  the mesh's own triangles is now left.
- **Several parts in one scan are modelled each by itself.** Two halves laid
  on one table were modelled as one part, or the smaller was dropped. A scan
  that holds more than one part now says so before it starts, with each part
  in a colour and its size: "Model each part" makes a job of every one that
  is ticked, and without an answer the scan is modelled as before. The parts
  stay where they lay in the scan, and once two are done one STEP holds them
  all in place.
- **A drawing of the part, with its sizes.** Beside the STEP there is now a
  drawing on one sheet, as PDF (and as DXF in Engineer): front, top, side
  and a view at an angle, the overall sizes, every hole with how many there
  are, how they lie and the standard size it matches, and the rounds, with
  the part's name, number and tolerance in the title block. The sizes are
  the model's own, in the unit chosen; one the scan did not see is marked.
- **A scan checked from datums, not by best fit alone.** *Datums*, under
  Points and faces (Engineer), sets the scan by three faces of the CAD part, as
  a drawing does: a flat face, a side or a hole, and an end or another hole.
  Points, faces, sizes and the verdict are then read from there, and each
  value's ± has the datums' own in it. The report gets a numbered first-article
  table, also as a CSV, and a measuring plan keeps its datums. A datum the scan
  does not show leaves the check "cannot be told", never passed. The parts
  list says the share read from the datums; figures from the best fit are named as
  such.
- **Every feature of the CAD part, measured at once.** *All features*, under
  Points and faces (Engineer), lists each flat and round face, cone, ball and
  circle with its size on the scan and its ±, and how far off its place is; +
  puts one on the list with limits, and all of them can be saved as a CSV.
  Cones and balls can be picked as sizes too.
- **Sizes on a cut through the part.** *On a cut*, under Points and faces
  (Engineer), cuts the CAD part where you say, lays the scan over its outline,
  and gives the radius of a corner, a diameter, a thickness, a distance or an
  angle from a click or two, with limits and its own ± as any other size, in the
  reports and in measuring plans.
- **The inspection report as data.** Beside its PDF, every inspection report is
  written as a JSON file for a program and a CSV for a spreadsheet: the verdict,
  each size with its limits, its ± and its result, and the places over
  tolerance. *Project*, *Serial number* and *Inspector* can be typed with a
  scan, on a finished check or in a measuring plan (Engineer), and are at the
  head of all of them. Text a spreadsheet would run as a formula stays text in
  every CSV the app writes.
- **Parts of one kind, charted.** A measuring plan shows each dimension across
  the parts it has measured, with its limits and each value's own ±, warns when
  one drifts towards a limit before a part fails, and gives Cp, Cpk and Ppk
  from thirty parts on, each with its own ±: capable, not capable or "cannot be
  told". The lot can be saved as a CSV. A part is known by its serial number,
  or counted.
- **Add a scan to a finished part.** A side that was not scanned no longer
  means starting again: "Add a scan…" takes another scan of the part, lays it
  on the first by marker dots or shape, and the faces the app had to guess
  become measured ones. Where the new scan shows otherwise, the places are
  listed and the part is built again there, the part before kept as a
  version. Where it cannot be placed surely it is refused, with what to do,
  and the part stays as it was. Also `scan2cad add` and
  `scan2cad_add_scan`.
- **What the cleanup is not sure of is settled in one click each.** The one
  click said it all in one line, with amber balls on the scan and nothing to
  click. Each is now a question of its own: a click turns the view to the
  place and lights the piece it is about, also one already taken away, and
  "Keep it" or "Take it away" ("Put it back" or "Leave it out") settles it.
  Simple asks them one at a time, Engineer lists them all. An answer is a
  step like any other, so Undo takes it back, and it stands when the cleanup
  is run again. The AI model's second look shows each place before its "Do
  it".
- **Words can be typed to the AI model in a cleanup again.** The box took no
  letters, only pasted text; so it was in 0.12.0.
- **A cleanup is not held up by an odd file.** Placing scans by their marker
  files takes a fraction of the time it took (Revo's own lists some 12 times
  sooner, the same places), and is bounded: hundreds of markers in even rows
  held it for a minute and more. A marker file of over 2,000 markers is
  refused and said by name. An E57 file whose pages or packets are not the
  standard's sizes is refused at once, not read a byte at a time. A long
  cleanup stays quick to change: its list of steps is kept a hundredth of
  the size it grew to (60 lassos: 2.5 MB, not 210), undo and all. And a
  step with a large distance (stray points within 50 mm, a selection shrunk
  by 50 mm) no longer runs for hours. What takes long has Stop under the
  view, and is stopped by itself where it gets no further; the cleanup is
  then as it was, and says so.
- **Points, faces and sizes measured on a scan checked against its CAD
  part.** *Points and faces*, under Inspect (Engineer), takes a point by a
  click or by its coordinates, faces of the CAD part with a tolerance of
  their own, and a diameter, distance or angle with its limits. Each is read
  at once with its own ±, numbered on the part, and printed in the report,
  the PDF and a CSV; one outside fails the part, one within its own ± of a
  limit cannot be told. The ± comes from the points' scatter, how much of the
  feature was seen and the scanner's last check; on made-up scans it covered
  the true size at least 95 times in 100.
- **Measuring plans.** What is measured on a part is saved as a plan with its
  CAD part (Engineer, *Save as a measuring plan…*) and run on every next scan
  of it: chosen in New scan, from the inbox folder `Plans/<its name>`, or on
  every scan of a folder until a count or a time. Each run is a line of pass,
  fail or cannot be told with every value, also as a CSV; a part that does not
  pass is left at that, stops the plan, or is copied to a folder. When the CAD
  part has changed the plan says so and measures nothing.
- **A part that is no good match says what to do next, and shows where.**
  Under its sentence stands one line with one button: read it as inches,
  check the axes and build again, an AI model where one is set up, or
  "Show me where". That turns the view to each place over the tolerance,
  worst first, and says what is wrong there in a sentence, with Next;
  Engineer starts a change or a hint from a place, and Studio's Review is
  clicked the same way. The inspection PDF no longer calls a face where the
  part is too big "Material missing". Before a run and under its steps the
  app says about how long it takes, once three runs like it are known.
- **The 3D view: the part's size, a flat view, a cut you can read, a
  right-click menu.** A scale bar stands in every main 3D view and the part's
  size beside its name, so a scan read in the wrong units is seen at once.
  Show › Flat view (Engineer) and Flat in Studio draw without perspective,
  so that parallel edges look parallel. The cutaway fills and hatches the
  cut face, draws the scan's own cut on it as a whole line with no specks, is dragged by a handle
  in the view, can be set on any face clicked (Engineer and Studio), and is
  kept with each part while the app runs. A right click that does not drag
  opens what can be done at that place: measure from it, a hint, a question,
  copy the point, fit, the six views; on a part in the list, its own menu.
- **Features by hand, and undo.** Each row under Features (Engineer) can
  leave its feature out, delete it or show the part as it stood after it,
  tried live with the fit said, and kept with "Update the part". Ctrl + Z
  takes back the last thing done in the open tool or under Features, Ctrl +
  Y puts it back, and a part gone back a version offers "Forward again".
  Two versions of a part, or two runs, open in two live 3D views that turn
  as one, side by side or one over the other with a line to drag.
- **Model it by hand.** New scan › More details (Engineer) has "Model it by
  hand": the scan is prepared and opens in Studio with no part yet, for a
  person to model; "Update the part" checks, measures and exports it as any
  run, and no AI model is asked.
- **The 3D view stays still while a part is changed or built again.** It
  keeps its place and its height, and the run's steps stand in its corner.
- **Reports on paper.** Long names break, headings stay with their tables, a
  table that goes on has its head again, and no scroll bar is printed. A part
  built with no AI model says "No target set" there, not "Not met". A
  warning about thin walls is no longer repeated for each change made.
- **A gear with whole teeth broken off is read as a gear** without an AI
  model, its missing teeth made whole and marked as carried on past the scan.
  Where the app is not sure, it builds the part as before and the log says
  why. A scan checked against its CAD part ends its log with pass or fail.
- **A drafted part that lies a few degrees askew** is found by its bosses,
  its holes or its ribs, and a sloping lid is less often taken for one.
- **Studio: a handle in the view, keys, the scan under the sketch.** An
  extrude's distance, a revolve's angle and a round's radius are dragged in
  the view (a light ghost follows, the part is built when the drag rests), and
  so are an extrude pulled from a face or up to a plane, and a spring's length
  (built on Preview: a spring takes the engine a minute). Changing an extrude
  pulled from a face no longer ends in "There is no feature 0". A rectangle
  started or ended on a point or a centre is joined to it. A dimension, and a
  round tried at several sizes, are answered in plain words.
  E, H, I, M and Shift + F open Extrude, Hole, Measure, Move a face and
  Round, and Enter the last tool again. The sketch editor, here and in the
  main window, can show the scan itself under the sketch, not only its cut:
  all of it or what lies near the sheet, turned to look, and with points
  taken from it. All 70 tools of the ribbon were run to a right answer
  (`docs/studio-tools.md`); on the way, OK pressed while faces are still
  being picked now keeps them, Fit a feature again works on a finished part,
  and Patch network by curves asks which regions to fill.
- **A sketch step that never came back.** The engine's page can freeze for
  good in Chrome 159. A sketch step it does not answer in 20 seconds is now
  given up with your steps kept, and "Try again" makes them on a fresh
  engine. Studio closed or left with a sketch open brings the later features
  back when it is opened again, keeps what was drawn, and says so. Not
  guarded yet: a run or a build that meets the same freeze.
- **The parts' list: pictures, groups, a pin, a part's own fields.** The list
  can be shown as pictures, each part cut to fill its picture, and a cleanup
  has a picture of its own. Parts go in groups, folded or open, and a pin
  keeps one at the top. In Engineer, New scan takes a part number, a
  revision, a customer and a note, printed on the report, the inspection PDF
  and the CSV, and found by the search. The main window and Studio open
  where and as large as they were left, with the part last looked at.
- **The cleanup page on big meshes.** Selecting on a mesh stays quick on
  millions of triangles: on one of 4.4 million a lasso lights in under a
  second with the view live, and the brush follows the pointer (144 frames a
  second, from 3.5). A mesh cut closed along a plane no longer leaves dozens
  of triangles without area, and keeping a preset says plainly that a
  plane's cut is not part of it.
- **Help where the tool is, and a first look round.** A "?" on each open
  tool opens the guide at its place, and the guide can be searched. The
  first finished part and the first cleanup each show three short notes
  beside what they name, once; Help › Show me round plays them again.
- **Changes not sent yet are kept.** What is changed under Features and the
  sketch open in the editor are kept with the part as they are made, and
  offered when it is next shown: "Take them up" or "Let them go". A reload,
  a crash or closing the window no longer loses them.
- **Touch and pen.** Two fingers move the view under every tool: together
  they pan, apart they zoom, twisted they turn it, and three turn it any
  way. A pinch zooms the sketch editor, the cleanup's strip has a Take away
  switch, a pen's eraser end takes away, and a long press opens the
  right-click menu. Tried with made-up touch events only so far.
- **Contrast themes and screen readers.** Windows' contrast themes are
  followed in every window, and a screen reader is told what each control
  is, where the keyboard is after a change, and what the change did. The
  left and right arrow keys go along a row of tools. Not yet heard with
  Narrator.
- **Studio and the sketch editor, mended.** A sketch from the scan's cut on
  a plane fitted to the scan reads the scan just inside it, with the side
  shown and an "Other side" button; lines, arcs and circles drawn from a
  point stay joined to it; Sweep marks its path as needed; Discard, "Update
  the part" and the tool's box no longer say or show the wrong thing;
  stopping the engine with Studio open no longer waits half a minute for a
  frozen page.
- **Runs and quitting, mended.** A part open in Studio could be queued to
  build again from the main window: it now says to update or discard there
  first. A run just leaving the queue as the app quit dropped out of it.
  Quitting with a job that would not stop could leave the engine or the
  model runner running. An installed app no longer takes the model runner's
  folder from the environment.
- **Inches.** Settings › Sizes in: millimetres or inches, one choice for the
  whole app. In inches every length shown and typed is in inches, in the
  main window, Studio and the cleanup page, on the report, the inspection
  PDF and the parts' CSV; a box also takes `1/4`, `1 1/4"` or `6.35 mm`.
  The part and its files (STEP, STL, 3MF, DXF) stay in millimetres.
  Studio's tips, the parameters, the guide and the desktop notices say
  inches too, and handles drag in round inch steps.
- **Build again follows Settings, and says what costs money.** A part once
  built with a paid AI model is no longer built with it again after the AI
  model is switched off in Settings; a model that costs money is named
  before Build again, Try again or Resume is pressed; "Build again with
  another model" opens on the built-in route while the AI model is off.
- **Smaller things.** Ctrl + K finds a part by its number, revision,
  customer, note or group, and the list's search finds groups too. The
  inspection PDF of a scan held against your own CAD part says that nothing
  was modelled and names the file. The report says whether material is
  missing or extra at a place, in place of "off". The cleanup says when a
  marker file was read but none of its markers lies on the scan. Leaving a
  cleanup while its points load no longer shows an error.
- **Selecting points in a cleanup is many times quicker.** Item, Grow,
  Shrink and Invert go on from the selection there is: on a scan of 2.9
  million points Grow takes a third of a second where it took a minute. The
  count says when a selection is still being worked out, quick clicks no
  longer queue up, and Delete waits for it.
- **Help for each tool, and a head that stands still.** The "?" of every
  tool opens a sentence about that tool, in Studio about its tab. The part's
  size is there with its name at once, and the 3D view no longer jumps when
  the model comes in.
- **Ask for a change, in Studio.** With a part open in Studio and an AI
  model set up, "Ask for a change" at the top takes a change in your own
  words: the model works on the part as it stands there, each thing it does
  is a step with the fit after it, yours to edit, suppress or undo, with
  Stop and the spend limit of a change. Nothing is kept until "Update the
  part". Tried with a made-up model only so far.
- **Studio, more mended.** A sketch shown in the view is picked by a click
  on its lines. A round being edited has its handle in the view, and Esc in
  a drag takes back all the drag did. A tool's box marks the field it still
  needs and names it ("Needed: Radius"). Sketches on a face of the part now
  open in both windows, and a cut seen edge-on is one clean line.
- **The desktop app:** a right click in a text field brings undo, cut,
  copy, paste and select all; a click on a notice shows the part it is
  about; Help has Show me round.
- **Your own AI agent, in Studio.** Claude Code, Claude Desktop or another
  MCP client can make a change asked for in words on the part as it is open
  in Studio: "Ask for a change", then "Let your own AI agent do it". You
  watch each step, Stop takes the part back, and nothing is kept until
  "Update the part". Tried with a script in the agent's place only.
- **Studio says plainly why a tool was refused** and what to do, once and in
  short, at the field it is about; the engine's long reason is behind "Read
  more". A sketch with several closed outlines offers each to choose with a
  click, and each field has a short description.
- **Cleanup: what an Item shows is what Delete takes**, to the point; Grow and
  Shrink can be pressed as often as you like, and deleting afterwards is much
  faster. Opening another part while something is still being worked out no
  longer brings the first one's results onto it.
- **The 3D view no longer changes height** just after a part or a cleanup
  opens.
- **The report and PDF of a scan checked against a CAD part** say "the CAD
  part" where they mean it.
- **A job about to start when the app is closed** is first in the queue again
  at the next start.
- **A broken part made whole:** the end past the break is no longer called
  extra material, no AI model is offered for it, and the report gives the
  share of the scan this side of the break beside the whole one.
- **Axes: a scan that lies a few degrees askew can be stood square.** Pick the
  face that lies flat, and a second for the front, see it, then build again.
  Walls that lean by a draft no longer count as a sign of wrong axes; a scan
  that leans as a whole does.
- **Two scans side by side in the cleanup** are both shown whole, also when
  the view was zoomed in on one place before.
- **On a light contrast theme of Windows** a scan without colour is drawn dark
  enough to be seen on the cleanup page, and a screen reader hears each change
  of a cleanup and of the queue once, without the queue strip's buttons.
- **When the engine freezes, the app notices within half a minute,** starts it
  afresh and goes on from the last save: a build once, Studio each time,
  saying what is lost. Before, a build could wait half an hour a step.
  Stopping the engine no longer waits half a minute for a frozen page.
  A change to a finished part goes on the same way, from what the AI model
  had already done, and so do a change asked for in Studio and a cleanup's
  mesh; if it happens twice, the part is put back as it was. A computer that
  is very busy, or has just woken up, no longer has a working engine closed.
- **A run cut short says how far it had got:** before modelling, while the
  part was being modelled, or after it.
- **In Studio's window the desktop app's menu is Studio's own** (Windows and
  Linux): its tool search, the guide by F1, the keys and Update the part.
- **Smaller things in the desktop app:** the taskbar button turns yellow for a
  part waiting to be modelled by hand too; a part with no activity yet no
  longer shows the line count of the part before it; the log names the step a
  slow quit waited for.
- **Studio, found by trying every tool once more:** a long reason why a
  feature does not build no longer pushes the 3D view and Update the part out
  of the window; pressing OK on the answer of Freeform body or Patch network
  no longer makes a second one, and one that does not build can be corrected
  in its box; the cutaway fills the cut where bodies overlap; in the sketch
  editor a finger held still ends a line; a part modelled by hand that the
  engine stopped under says so in plain words.
- **Studio asks before a slip of the hand is built:** a pattern of very many
  copies, or a size far too large or too small for the part ("Use it anyway"
  if you mean it); a pattern the engine could not hold is refused, wherever
  in the app a part is changed, with how many it can have; a swapped
  smallest and largest value is put right, and a failed import or patch
  network is no longer left in the history.
- **A scan checked against its CAD part is shown in 3D,** and "Show me where"
  goes through the places that differ. It shows that part's size from the
  start, says Pass or Fail alone, and gives its standard sizes as the CAD
  part's.
- **Studio's Review knows a broken part:** it shows where the part was
  carried on past its scan, lists real faults first, and says how well the
  rest matches. After you change a part's axes, the report describes how the
  part stands now. An AI agent can turn a part by directions, or have it
  stood square.
- **The Smooth brush smooths everything you painted.** A long stroke stopped
  at its first 200 places without saying so. It is also much quicker, and the
  line under the view says about how long a stroke takes on a large mesh.
  Selecting on a very large scan says that it takes longer there.
- **A change that could not be made says why where you asked for it,** or at
  the top of the part when you come back to it, and what you
  changed stays in its fields, after Cancel too. Cancelling a change no longer
  speaks of the first build's turns, and a cancelled run that used no AI model
  no longer speaks of turns paid for. Building a part again says first when
  changes under Features would be let go.
- **Smaller things in the main window:** what "Try it first" found stays in
  sight at the top of Features; Scan faces stays painted after a change, and
  its buttons work at the first press. With "export STL" switched off, a part
  has its 3D view and its compare to the scan. Searching says where the words
  were found when they are not in the part's name. The 3D view stays still
  while a change is tried or made in Engineer, and as a part opens in a
  narrow window. Screen readers hear a build start once, with the part's
  name.
- **"Loading the part…" no longer stays over a part that is there,** which
  could happen when parts were changed quickly or a part was updated as it
  loaded.
- **Studio answers in plain words,** without what the engine says to an AI
  model, and a feature fitted again gives its number first. Edit a patch
  network lists only the networks, with their points and where they lie. Stop
  says at once that it was heard.
- **The sketch editor shows the sketch before the scan is cut,** and says what
  it is working on. A curve that starts on a point is joined to it.
- **A part modelled by hand shows its own steps** while it runs. Version
  pictures are no longer empty, and a cutaway seen edge-on no longer shows
  specks.
- **Quitting the desktop app** no longer waits up to 4 seconds for its own
  page, and asking to quit twice no longer cuts the first quit short. Run
  from the sources, the desktop app keeps `SCANLOCAL_ENGINE_DIR`,
  `SCANLOCAL_ROOT` and `SCANLOCAL_DATA_DIR` where they are set; an
  installed app always uses its own.
- **The cleanup page selects and deletes as a scanner program does.** The
  tools were a row of words over the view, and the view stood still while one
  was held. They are now one strip at the view's foot, with pictures, in Revo
  Scan's order, and the view moves under every tool: Ctrl + drag turns it,
  Shift + drag moves it, the wheel zooms.
  **What your hands knew has changed.** A shape now adds to the selection
  without a key (before, it replaced it, and Shift added); Ctrl + Shift, or
  Alt, takes away (before, Ctrl did). **B** is now Piece (it was P) and **C**
  is Clip (it was K), a line across the view that selects one side of it; the
  cutting plane went from C to **K**, the brush that selects from B to **N**,
  and its size is on `[` and `]`. Item is in Engineer only now. The keys stand in a line under the view and in Help → Keyboard.
  A selection takes only what is shown: a scan switched off, or what the
  plane hides, is left alone. The cutting plane is in Simple too. It is set by
  three clicks, by what is selected, through three markers, from a scan's P3
  file or square to X, Y or Z, and what it hides can be selected or deleted.
  With a mesh made, the strip turns from Points to **Mesh**: the same tools
  select its triangles, Delete takes them off as a step, and a tick fills the
  hole that leaves. The plane cuts the mesh where it stands, the cut closed or
  left open. The panel shows one stage at a time — Tidy, Align, Mesh, Files —
  with the steps always under it. Not tried yet: a real scanner's P3 file, and
  meshes of millions of triangles, where selecting may lag.

- **Studio: a finished part worked on by hand, with every tool of the
  engine.** A window of its own for one part, laid out as CAD programs are.
  Press **Studio** under Edit (Engineer), or "Edit in Studio…" under ⋯. The
  tools are in a ribbon, the commonest first: planes and cylinders fitted to
  the scan, extrude, revolve, hole, pattern, mirror, round, chamfer, shell,
  draft, faces moved or deleted, bodies combined, the checks against the scan.
  Every other tool the engine has is under All tools, and Ctrl+K finds any of
  them. A tool opens as a box over the view, with Pick buttons for faces,
  edges and points, a Preview for what builds a feature, Cancel and OK. On the
  left are the part's objects and parameters, and its history: a feature is
  changed by a double click, and renamed, suppressed, moved, deleted or rolled
  back to from its menu. After each change the part is built again and its fit
  against the scan is said, before and after. "Update the part" measures and
  exports it and keeps it as a new version, the one before kept too; "Back to
  as opened" and "Discard" take everything back. While a part is open there,
  the engine is held for it and nothing else is built. Changes left in a
  window that was closed are saved and offered again. A sketch is drawn in
  and changed there too, in the same editor as the main window's, over the
  view: "Edit the sketch", "New sketch" on a plane or a flat face, and
  "Sketch from the scan's cut", which cuts the scan at a plane you move,
  fits lines and arcs to the cut and opens them to edit. Done makes the edit
  one step of the history; Cancel leaves nothing of it.

- **The main window: a view cube, a cutaway, a search of commands, and
  Settings in groups.** A cube in the view's corner turns with the part and
  takes the place of the four view buttons: click a side to look from there,
  drag it to turn the part, press the house for the whole part. It is in
  Simple too, and on the cleanup page. **Cutaway** (Engineer: under Show;
  Simple: "Cut the part open" under More tools) opens the view across X, Y or
  Z to look inside; the part's files stay whole. The cut is not closed over
  yet: you look into a hollow shell. The tools over the view have pictures
  beside their names. **Ctrl+K** finds any command, tool, Settings pane or
  part by its name. Settings lists its panes down the left under four headings
  (AI, Scans, Output, This app), with a field to find a setting. **Ctrl+Z**
  goes back to the part as it was before its last change; it asks first, and
  the part as it is now is kept as a version.

- **The app updates itself from its GitHub releases.** The update check had
  no address built in, so it checked nothing. It now asks the latest release
  of github.com/Uname-a/scan2cad-local when the app starts and once a day,
  downloads a newer version in the background, checks it against the maker's
  signature, and installs it when you restart or quit. Settings → Updates
  turns it off. Versions 0.6.0 to 0.12.0 take updates too once
  `https://github.com/Uname-a/scan2cad-local/releases/latest/download/latest.json`
  is put in Settings → Updates → Update address.

- **The app is open source now: GNU AGPL-3.0-only, with commercial
  licences.** Scan2CAD Local's own code was proprietary. It is now free
  software under the AGPL, the licence its engine has, and the same code is
  sold under a commercial licence to those the AGPL does not suit
  (`COMMERCIAL.md`, beside `LICENSE` in the installed app). The installer's
  licence page and Help → About say so. A commercial licence covers the
  app's own code only: Banana Scan stays AGPL in every copy. Every installer
  now carries the app's own source beside the engine's
  (`resources/app-source.zip`, the commit named in `resources/APP-SOURCE.txt`).

- **A finished part opens on its STEP's faces, and faces can be edited.**
  The 3D view shows the part as a CAD program does: each face of the STEP
  file in a colour of its own, its edges drawn. The colours against the scan
  are one press away ("STEP faces | Deviation colours"), in Simple and
  Engineer. In Engineer, **Edit faces** picks faces by a click and deletes
  them (a hole, boss or round whole, if wanted), those round them closing
  the gap, or combines faces that touch into one. Combined, a run of
  faces off one extruded outline — the narrow strips a curve was built of —
  becomes one smooth face: its pieces in the sketch give way to one line,
  arc or curve, and the part is built again on it. Other faces are combined
  by the largest running on over the rest. Each edit is tried on the part
  at once with its fit before and after, can be undone, and is kept with
  "Update the part"; one that cannot be made is refused with the reason, and
  a deletion the engine is still at after 30 s is given up. The tool that
  shows the faces read off the scan is now "Scan faces". The faces are read
  with OpenCascade (occt-wasm 5.28.0), a new part of the service.

- **Features and faces found from each other.** Under Features (Engineer) a
  feature's name lights the faces it made on the part, their outline seen
  through it; a click on a face names its feature under the view and marks it
  in the list. A sketch, or a surface a split cuts with, lights what was made
  from it; a feature with no face left on the part says so. With Edit faces
  open, a feature picked in the list picks its faces. It follows a part tried
  live, and the line stays over the deviation's colours. Each run and update
  now keeps which feature made every face; of parts made before, those of
  one body show what their kept sample of faces tells, and the others say it
  is not known until they are updated or run again.

- **Banana Scan moved to e9fc3e7 (its 0.15.11): right readings on long thin
  faces, and a faster deviation map.** On a scan of 100,000 vertices or more,
  the search on the graphics card could take the wrong face where a part has
  long thin ones: on a bracket of bent sheet 135 of 144,293 readings were off,
  by up to 0.0097 mm. Each is now the processor's to 1.3e-6 mm. The map on the
  reference makes its second search on the card too: a plate's in 1.2 s for
  25.2 s. If that search has to run on the processor the log says why. With it
  come ScanRuler 0.15.1 to 0.15.11 (faster fits of circles, cylinders, cones
  and tori) and version 5.28 of the CAD kernel. The three bench parts give the
  same results, STEP and STL as on the engine before. The AI model may use the
  two new mesh tools, `mesh_find_bores` and `mesh_resize_bore`.

- **A large part's mesh is no longer damaged, and closing a cloud takes about
  a fifth of the time.** A mesh of more than 2.1 million vertices (a large
  part at Fine) had edges taken for one another as it was closed: the skin of
  a 570 mm part was split in 157,000 places where 8,600 were right, had
  vertices that were no numbers, and its sides never scanned were not left
  open. In 0.12.0; a large part meshed at Fine with it is worth meshing again.
  Closing now also works each distance and each inside-or-outside out once,
  not up to eight times: 222 s of processor time became 41 on a scan of 2.9
  million points at Fine, 28 became 6 on a small one at Quick. On the largest clouds the graphics
  card tells inside from outside, 31 s; the job's log says so. The meshes are
  otherwise the same to the last bit, with a card or without.

- **A part the built-in route cannot fit no longer spends minutes on its
  finish.** Without an AI model, the app squares a part's short sides, leans
  its walls and puts rounds and chamfers on after it has kept its best
  profile. Where under 25 % of the scan lies within tolerance of that profile,
  there is too little of it on the part to read these off: the short sides,
  the walls and the chamfers are now left out, and the log says so; the rounds
  stay. A freeform mesh kept at 23.7 % took 6 minutes from start to end in
  place of 25, and ended at the same 23.7 %. Parts that fit better keep every
  step. On those, where edges were tried both as rounds and as bevels and the
  rounds stay, what built is put back, in place of every edge being read and
  tried a third time.
- **The small holes of a large scan are filled in seconds.** While repairing
  a scan the app closed its holes one at a time wherever some had to stay
  open (the open end of a bore), and each took the engine another pass over
  the whole mesh. A Revopoint mesh of 4.4 million triangles with 270 small
  holes once spent 44 minutes there and never finished. The app now
  asks for the list of holes, picks out the bores' ends, and closes the rest
  in one go: 13 s on that mesh. The same for the holes left by marker dots
  taken off a scan that has holes of its own. The log now says how many
  holes could not be closed.

- **Finding a scan's loose pieces is some ten times faster on a large cloud.** On
  2.9 million points 0.7 s of processor time for 7.9, the same pieces. It is
  behind taking loose bits away, the walls and background, clamps, marker
  dots, selecting a piece and the AI's look at a cleanup.

- **The AI's close-ups of a loose piece show it whole.** While cleaning a scan
  with the AI's help, a wall of the part in front of the piece, outside the
  picture, cut a gap in it: of a bit beside the cap, the lower half was gone.
  What is outside the close-up now hides nothing.

- **Aligning scans by their shape takes some 40 % less time.** The search for
  the nearest point stops at the first that can be it, and passes over empty
  space. Five sets of Revo scans land in the same places as before, to the
  last digit. No graphics card needed.

- **Cleaning a scan is faster on a computer with a graphics card.** The
  searches for each point's nearest neighbours, under the stray points, the
  doubled layers, the smoothing, the normals and the marker dots, run on the
  card for clouds of 100,000 points and more. The cleaned cloud is the same to
  the last bit as without a card. Made for any maker's card, tried on NVIDIA
  so far. Where there is none, or it fails, the processor does them as before,
  and the job's log says which did. Settings › Engine › Engine graphics on Software keeps cleanups
  off the card too.

- **Engineer is a workbench.** The 3D view stands beside one panel with the
  open tool's options and the part's tabs (Features, Checks, Ask, Report,
  Activity), so the view is some 620 px tall in a 1366 × 820 window where it
  was 280, and nothing scrolls but the panel. The panel's edge is dragged (or
  moved with the arrow keys) and its width kept; the parts' list folds to a
  strip. The tools are in three groups: Inspect (Measure, Deviation,
  Section), Edit (Faces, Feature, Sketch) and Scan (Axes, Hints, Prepare,
  Scan faces). How the view shows the part lies over it: STEP faces,
  Deviation or Scan alone, the standard views, and a Show menu. The results
  are on one line under the name, all figures under Checks; a click on the
  angles off, or on the inferred regions, numbers them on the part and lists
  them beside it. A window too small for both has the panel under the view.
  A view taller than wide keeps the whole part in sight as it is narrowed.

- **Simple asks less at a time.** The left column holds New scan and the
  parts, nothing else. A scan dropped anywhere in the window, or New scan,
  opens one window with the files and what each is taken for (a scan, the CAD
  part to check against, a texture, not used), then the questions that were
  in the column. Its button leads to the scan shown before it runs (0.12.0),
  its settings folded there as they were just answered; with that turned off
  it builds at once and says so ("Build 2 parts"). Ticked "Skip this window",
  a drop goes straight in with the answers it has. In Engineer what a scan is
  to be stands in the panel beside the view, not over it.
  Under the part, the request for a change is a bar in place of a tab, on
  screen with the part but in a very low window; under it, one line says how
  many things the model assumed and numbers them on the part. The line at a
  part's head opens with the word the list has on it, and "Close", which read
  as a button to close the part, is "Close match".

- **Seven faults in the window.** A part the person changed read "Good
  match" at its head and "Close" in the list: both go by one rule. Simple's
  "More tools" menu was cut off at the left, and Simple told people to tick
  "Inferred", which only Engineer has. After the Deviation tool the next part
  opened in its colours: each part opens on its STEP's faces, and closing
  Deviation or Scan faces puts the view back as it was. A scan nothing was
  done to yet says "Not cleaned yet", not "Cleaned". Cleaning in Engineer no
  longer scrolls sideways, and its two links look like buttons again.
- **Banana Scan moved to f0d6735.** Its agent server takes cross-spawn
  7.1.2 in place of 7.0.6, which the weekly audit flagged (three command
  and argument injections on Windows). Nothing else in the engine changed.

- **The log says where the alignment's search ran.** Once a fit, the log
  reads "Alignment: nearest faces for its samples searched on the graphics
  card (…), the fit in … s", or on the processor and why. The automatic
  fit pairs its samples on the card: on a 2.6 million vertex scan, 2.7 to
  4.7 s where it took 12.5 to 43.7 s, the fit the same within 1e-5 mm
  (GPU.md, GP11).

- **Banana Scan moved to 378a417.** The alignment's closest-point passes
  find their nearest faces on the graphics card, and the fit says which
  search ran. No tool the app had reviewed changed; the app's tests
  against the engine pass. Not benched on the test scans, which are on the
  other computer: on synthetic scans the fits agreed with the processor's
  within 8e-6 mm (GPU.md, GP11).

## 0.12.0 — 2026-12-13

- **The map on the reference says where its search ran too.** Its line in
  the log reads "Deviation map on the reference: nearest scan faces
  searched on the graphics card (…), the map in … s", or on the
  processor and why. A reference cut into 100,000 readings or more is
  searched on the card: 0.5 s where the processor took 3 to 9 s, the same
  readings within 1e-5 mm (GPU.md, GP10).

- **Banana Scan moved to 8765744.** The map on the reference finds its
  nearest scan faces on the graphics card, as the scan's map does, and
  says which search ran. No tool the app had reviewed changed; the app's
  tests against the engine pass. Not benched on the test scans, which
  are on the other computer: on synthetic scans every reading agreed with
  the processor's within 7.2e-6 mm (GPU.md, GP10).

- **Banana Scan moved to 458c842.** A deviation map says which search
  found its nearest faces, the graphics card or the processor and why, and
  the log above says it. No tool the app had reviewed changed; the app's
  tests against the engine pass, and a map measured through the app on an
  RTX 2070 SUPER logged "searched on the graphics card (nvidia turing)",
  a scan under 100,000 vertices "on the processor, as the scan has fewer
  than 100,000 vertices". Not benched on the test scans: the change adds
  a few words to the map's answer and moves no search (GPU.md, GP8).

- **A scan is shown before it runs.** A scan dropped on the window no longer
  starts by itself. It is read from its file — no engine, no AI model,
  nothing spent — and shown in the 3D view with its size, its triangles or
  points, and the units it is read in. A panel over it holds what it is to
  be (what it is for, the units, a tolerance, a description, the axes check),
  and **Measure**, **Prepare** (a box to keep, the brush and the lasso,
  smoothing, holes) and **Hints** work on it as its file has it. One button,
  **Build this part** (or **Clean this scan**, **Check it against the
  part**), keeps all of it and starts the run; several dropped together wait
  in the list, with **Start all**. A mesh over 400,000 triangles is drawn
  thinned; the run reads all of it. A box drawn here is cut in the file's
  own axes before the scan is aligned, so what it left out cannot come back
  inside a box squared to other axes, and the alignment reads the part
  alone. A part under 8 mm with no units stated offers **Read it as inches**
  before anything is built. Turn it off under Settings → Pipeline ("Show
  each scan before it runs"); the inbox, the command line and your own AI
  agent's scans start at once, as before. The tools are left for after the
  run on a part scanned in pieces, a scan far from its file's origin, and a
  scan in other units cleaned before it is modelled.
- **The box to keep is dragged by its sides.** While Prepare is open, the
  box in the 3D view has a dot at the middle of each side: drag one and that
  side follows the pointer along its own axis, the fields following it to a
  tenth of a millimetre. A side stops short of its opposite side, and of
  flying out of sight. Typing the numbers works as before. The dots are put
  away while the brush or the lasso has the pointer, and a side seen end-on
  is left to the view: turn it, then drag.
- **Dependencies with known vulnerabilities moved to fixed versions**
  (`npm audit` reads 0 in `server` and `desktop`). In what ships:
  cross-spawn 7.0.6 → 7.1.2 (three command and argument injections on
  Windows; the service has it through the MCP SDK). In the tools that only
  build the installers, never installed on a client's computer: tar 7.5.23 →
  8.1.8, glob 7.2.3 → 14.0.9 and minimatch 11.0.8 → 11.0.13, held there by
  `overrides` in `desktop/package.json`, since electron-builder 26 still
  asks for the old ones. With glob 14, `@electron/asar` 3's own
  `createPackage` no longer returns; electron-builder does not call it (it
  packs through `createPackageFromStreams`), and a Windows installer of a
  small app was built with these versions to see it.
- **Fixed in the 3D view's tools.**
  - Axes: the long side chosen on one part stayed chosen on the next, whose
    view was then turned by a choice nobody made for it. "Build with these
    axes" could act on the part shown before, and did nothing where the 3D
    view could not start.
  - Prepare: opening a part while another's model was still in the view
    started its box from the other part's size. A box field left empty was
    sent as 0.
  - Features: a change cancelled while it waited in line left the list
    saying "Rebuilding…" for good. A number cleared from a field was sent as
    0. A change sent just as another part was picked locked that part's
    list.
  - Add a feature: a point picked on one part was kept, and used, on the
    next.
  - Measure: a part under way shown after another kept the other's
    measurements over it.
  - Faces: opening it counted as the person switching the scan's points on,
    so they stayed over every later part's deviation colours; a face listed
    before a rebuild could be made into a feature of the rebuilt part.
  - Hints asked for before anything was in the view were not drawn until
    the list changed.
- **The log says where a deviation map's search ran.** Each deviation
  map's line in the log reads
  "Deviation map: nearest faces searched on the graphics card (…), the map
  in … s", or on the processor and why (a small scan, no WebGPU adapter, a
  card that refused). Before, a search that could not run on the card fell
  back to the processor without a word (GPU.md, GP8).

- **A graphics driver the browser refuses is no longer forced.** The
  desktop app stopped passing `ignore-gpu-blocklist`: where Chromium
  refuses a computer's graphics driver (some old Intel and AMD drivers),
  the app draws in software, as the service's own browser already did,
  rather than on a driver that can draw wrongly or crash. The log's
  "Engine graphics:" line says which, and where the browser refused a
  card the computer has it names the card and its driver and says that
  updating the driver may let the engine draw there; likewise where
  WebGPU alone was turned off for it (GPU.md, GP24). Settings › Engine
  shows the line.

- **Engine graphics, a setting, and a page that loses its graphics.**
  Settings › Engine › Engine graphics: Auto, Graphics card or Software
  (GPU.md, GP5). Auto is as before, and now also starts the service's
  engine browser again in software, before the next run, once its page
  has lost its graphics context twice (a driver that resets); Graphics
  card never moves it; Software draws on the processor, in the desktop
  app from its next start. The engine's page counts the contexts it
  loses, not those it lets go of itself, and the log says each one
  (GP4). What the engine draws with and how often it lost its graphics
  are shown under the setting and kept in the diagnostics bundle.

- **The engine on the graphics card when the service runs on its own.**
  The headless Chrome or Edge the service starts for the engine page was
  told to draw in software; it now draws on the graphics card, and its
  WebGPU has the card for the engine's searches. Back to back on this
  computer, the built-in route took half the time: the plate 101.5 s to
  49.9 s, the cap 247.2 s to 123.4 s, with the same results. The desktop
  app's own engine window was on the card already. The log now says what
  the engine draws with ("Engine graphics: …"), in the app and the service
  alike; a page that does not come up on the card is started once more in
  software, and `SCANLOCAL_ENGINE_GRAPHICS=software` asks for software
  (GPU.md, GP3 and GP4).

- **A run's clock.** A run's result says where its seconds went
  (`clock`): each step's, the app's own calls to the engine tool by
  tool, and with an AI model the time its answers were waited for apart
  from the time its tool calls took. Before, the one clock was the run's
  whole time, and the gaps in a log had the model's thinking in them. The
  report has it under "Time"; the bench keeps it with each result and
  prints "Seconds by stage" under its table, so two runs compare on time
  step by step. A run picked up from its checkpoint goes on counting; a
  change to a finished part keeps the run's clock. A run that fails or is
  cancelled writes no result, so its log says where its seconds went
  (GPU.md, GP1 and GP2).

- **Banana Scan moved to d0b9333** (pull requests 70 to 73). The engine's
  freeform body and patch network take a time limit of their own, holding
  the meshing after the last build step too, and the review answers
  without its volume compare past 300 s rather than failing at the
  engine's 600: on an open moulded tray, a network given 30 s ends in
  120 s and a review given 60 s in 92 s. The app does not pass these
  limits yet (SCANRULER-0.15.md, SR10). Also in: Banana Scan's STL to CAD
  workspace, in beta and off unless switched on in the engine's Settings
  (its three tools are not listed to the app's model while it is off),
  three-mesh-bvh 0.10. No tool the app had reviewed changed. Engine tests
  6 pass. Bench, built-in route: plate 8/8 sizes, fit 100 %; fridge
  bracket 84.7 % within 0.1 mm, as before.

- **Banana Scan moved to 6fe34e3** (pull request 67): ScanRuler 0.11.3 to
  0.15.0 taken in. Mesh Tools gains Stretch, Magic extend and Smart scale;
  the deviation map can export the reference pre-deformed; PDF flatbed
  scans open; the engine's page is in English or German. The nine tools
  the engine lists that the app had not reviewed (five of ScanRuler's, and
  Mesh Doctor's four, listed now the engine's list is regenerated) are in
  the model's guard: none touches a file but the pre-deformed export, which
  writes one.
- **A round or a chamfer has 90 seconds to build.** One the built-in route
  reads off the scan and the kernel cannot finish used to hold the run for
  the engine's five minutes, and was then left in the part's tree switched
  off. It is now stopped at 90 seconds and taken off, like one the kernel
  refuses, and the log says which earlier rounds its edges ran into.
- **Extrudes up to a plane behind the sketch are in the CAD scripts.** The
  FreeCAD, Fusion and SOLIDWORKS scripts left out an extrude between two
  planes whose sketch was not between them, and one up to a plane behind
  its sketch: the engine used to build those wrong. It builds them right
  since ScanRuler 0.12, so the scripts now make them, with the ends the
  engine gives them (checked against the engine).
- **Clean the scan before modelling** (Settings › Pipeline, off unless
  chosen): a scan for CAD has the table or turntable it stood on, any
  doubled layers and a point cloud's floating specks taken away first,
  where the scan check finds them; nothing smoothed or thinned, and what
  went listed in the report. A point cloud
  stays a cloud, a mesh keeps its own triangles; a part in pieces has each
  piece cleaned before they are merged.
- **Marker blocks told from the part.** A part scanned among marker blocks
  (small many-sided blocks with stickers on their faces) no longer has the
  blocks taken for part of it, nor, where bits of the mat under them scanned
  and joined a few into a piece larger than the part, that piece taken for
  the part. Clean a scan's check names them ("4 marker blocks round the
  part"), its one click takes them, the pieces list marks each, and the
  setting above takes them before a run models the part. Tried on 73 Revo
  Scan projects: every piece carrying Revo Scan's own markers in four scans
  was found, and nothing else anywhere. The marker mat is found too, where
  it scanned as one sheet round the part or as a sparse lattice of pieces
  ("the marker mat round the part, in 4 pieces"), and blocks scanned off on
  their own. A part standing off its table or turntable on something the
  scan did not see no longer has the table left in when the marker blocks
  stand on it.
- **E57 files open in other programs.** A cleaned cloud saved as E57
  could not be opened by programs reading E57 through libE57Format
  (CloudCompare, pye57) unless it lay round the origin, as a scan seldom
  does. Checked with pye57: every point read back within half a micrometre.
- **A closed mesh as close to the scan as an open one.** Clean a scan's
  closed mesh is now the surface its points close, mended, where it was a
  wrap rounded to the size of its ball: on a part scanned from both sides,
  95.4 % of the points within ±0.1 mm at Fine (Revo Scan's own mesh:
  95.6 %), where the wrap had 85 %; on a ring scanned from one side, 100 %
  where the wrap had 79.5 % and bridged its inner groove. Quick quality
  meshes on a grid twice as fine as before: on Revo scans 5 to 8 points
  more within ±0.1 mm, and a thin shell no longer filled solid, for about
  twice the meshing time. Fine quality now
  makes a finer mesh than Quick, open or closed (it made the same), and the
  mesh no longer has edges three or four triangles share where two sides of
  a thin wall meet: Quick's open mesh had over a thousand such faults. The
  meshes are larger for it; a triangle size makes them smaller.
- **Revo Scan's marker files read.** Drop a scan's `.mkf` beside it in
  Clean a scan (cap2.mkf with cap2.ply) and markers align it though Revo
  Scan cut its dots out of the points. A global-marker project's
  `fuse.mkf` (any `.mkf` of no scan's name) is the frame: each scan is
  fitted onto it, so two scans need no markers in common. The alignment
  note says which markers came from files and whether the frame was used.
- **A refused fit offered.** A scan aligning by shape refuses for a doubt
  is shown at its best fit, marked "not placed for certain" with why, and
  a "keep this fit" box takes it; it is never placed by itself. On Revo
  Scan's merges the fit offered was right each time (0.08–0.28 mm from
  Revo's own on average).
- **Aligning scans by shape: a part turned over between scans.** A thin
  part's far side, behind the near side and facing the other way, is no
  longer read as one scan passing through the other (a 2.5 mm plate's true
  pose read 43 % "inside", so it could never be found). And where the best
  fit does pass through the other, it is tried turned half round as well: a
  test block turned over goes back right in three tries of four, where all
  were refused. Measured on five of Revo Scan's own merges: where the app
  places a scan it agrees with Revo's merge, and nothing it placed before
  changed.
- **Clean the scan: every gap the plan had left.**
  - **The cloud:** remove what is far from the part (walls, background);
    simplify to a count of points; marker dots found by intensity; "too
    noisy to fix" said; smoothing only a selection; scale; set the part's
    axes from a flat and an origin.
  - **The mesh:** a detail level (high, medium, low) and a triangle size;
    holes told apart (a bore's end kept open, a marker's hole, a small gap,
    a side not scanned), ringed on the view in their colours and filled by
    kind; what simplifying cost, shown with the step; a mesh scan kept as
    scanned (its own triangles, less what was taken).
  - **Files:** E57 out; the cleanup's report as JSON and PDF, and "The
    report" on the page.
  - **Aligning:** picks dragged, and snapped to a marker dot's or a round
    hole's centre.
  - **Compare** the scans as read with what the steps left.
  - **The AI model's second look** also at patches both smooth and noisy:
    noise smoothed there only.
  - **Fixed:** a report printed to PDF came out blank where the new tab had
    not yet loaded the page (the inspection report used the same printing).
- **A cleanup's mesh tries the engine twice.** When the engine's browser does not
  start (it once never answered), the browser is closed and the engine started
  once more, so a scan cleaned unattended — from the inbox, the command line,
  or several dropped at once — no longer ends failed for it. Not tried again
  when the engine waits for consent or the run was cancelled.
- **Remove the base no longer shaves the part's foot.** The band taken with
  the table kept the bottom 0.1 mm of every wall standing on it; now a point
  where the part carries on straight above stays. On the test scenes, none
  of the part is taken (up to 528 points before); the table still goes, but
  for a strip under 0.15 mm wide round each foot.
- **Two modes, side by side: Scan to CAD and Clean a scan.** Two tiles at
  the top left, each saying what it does, take the place of "Cleaning the
  scan, no CAD" in the "What is it for?" list. The drop's words, the choices
  under it ("What is it for?" or "Clean it with") and the page shown before a
  part is opened follow the mode, which is remembered. In a narrow window
  they are one small switch beside New scan. The arrow keys move between
  them.
- **Banana Scan moved to e5354fb** (pull request 61): filling holes no longer
  doubles edges, so Mesh Doctor's repair leaves a cleaned scan's mesh with no
  faults. On the test plate, 487 faults to 0 (14 were left before), in 12 s
  rather than 35 to 50.
- **Clean the scan, phase 5: presets and many scans at once (CLEANUP.md K38
  to K40).**
  - **Cleanup presets:** Draft (thinned, meshed quickly, for a look),
    Standard, and Fine detail (a light stray filter, the dots cut close, a
    fine mesh), beside Tidy it up; Make the mesh follows the one chosen.
    Engineer keeps a list as a preset of your own, for a scanner.
  - **Clean it with:** by the drop, each scan is cleaned and meshed as it
    comes in, several at once. The choice is remembered for each scanner
    calibration.
  - **The inbox:** scans saved into its `Clean` folder are cleaned, not
    modelled; `Clean/<preset>` uses that preset; a details file can say
    `{ "clean": "Draft" }`.
  - **The command line:** `scan2cad --clean` and `--clean-with <preset>`,
    the files beside each scan in `<scan name> clean`.
  - **The guide:** two topics on cleaning, and the cleanup's keys in Help ›
    Keyboard. Every text in the ten languages.
- **Clean the scan, phase 4: the AI model's help (CLEANUP.md K32 to K36).**
  It only ever proposes steps; phases 1 to 3 work without it.
  - **Which is the part?** The model is shown pictures of the scan, drawn by
    the service, with the pieces lettered, beside the rules' table and the
    part's description. Where the rules and the model agree and are both sure,
    Simple takes the rest away. Where they differ, it asks once, with a
    close-up: "Is this your part?"
  - **Ask in words:** "take off the clamp on the left" becomes steps, checked
    and shown before they are kept.
  - **A second look** (Engineer) at doubtful marker dots and open holes.
  - **Let the AI clean it** (Engineer): the model works the list step by step
    within the turn and spend limits in Settings.
  - **Your own agent** has the same tools over the MCP server
    (`scan2cad_clean`).
  - **Spend and privacy:** off by one switch in the cleanup's panel
    (`pipeline.cleanAi`). The panel says whether pictures leave this computer.
    Spend counts against the run and month limits.
- **Clean the scan, phase 3: several scans placed and merged (CLEANUP.md K24
  to K31).**
  - **Align automatically:** the scans placed on one another by their shape,
    the locked ones held still, the error spread over all of them. On test
    scans from three sides each landed within 0.03 mm of where it belongs.
  - **Refused rather than guessed:** a part that fits as well turned another
    way, a fit that passes through the other scan or stands off it, and too
    little in common (under a tenth) are each said so. A plain cylinder and
    a plain box are refused.
  - **By three points:** pairs picked on two scans side by side, each pair's
    gap shown from the third on, then a close fit after if asked.
  - **By marker dots** (Engineer): dots matched by the distances among them.
  - **By hand** (Engineer): the gizmo, the arrow keys, or a typed move and
    turn. A pose can be copied and pasted; kept lists keep the poses.
  - **What you keep is what you get:** every alignment is shown first and
    changes nothing until kept, and the merge uses the poses kept. The view
    can be coloured by the gap between the scans.
  - **Merge the scans:** where scans overlap, the better-seen one's points
    are kept; outside the overlap nothing goes.
  - **Pieces:** a part scanned in pieces can be given pairs of points for
    Banana Scan's merge (`POST /api/jobs/{id}/pieces`).
- **Clean the scan, phase 2: the mesh (CLEANUP.md K15 to K23).**
  - **Make the mesh:** the cleaned points are meshed closed, or open where
    nothing was scanned, quick or fine. It runs in the queue on Banana Scan,
    whose mesh tools mend it after.
  - **Simple's one click** adds Mesh Doctor's repair and fills the holes under
    Settings' size with tangent patches. A larger opening is listed with
    "Fill it" and never closed without asking.
  - **A cloud left open where it was never scanned** (the side a part stood
    on) is closed by its normals when the wrap cannot settle, as a modelling
    run does. On a test plate it drew 2,607 mm² across; one repair took its
    faults from 487 to 14.
  - **The mesh's own steps:** fill holes (by size, by number or at a place),
    bridge a hole, smooth (all over, or with a brush), simplify, remove small
    pieces, repair, cut, mirror and flip. Each can be changed or undone with
    the cloud's.
  - **Files:** the mesh as STL, 3MF, OBJ, PLY or GLB; the cloud as PLY, XYZ,
    ASC, PTS or PCD.
  - **Model this part** starts a new part for CAD from the cleaned scan.
  - **Banana Scan moved to e150f1b** for the tools behind this: tangent hole
    fill, bridges and the list of rims (pull request 59), and Mesh Doctor
    (pull request 60).
- **Clean the scan, phase 1: the cloud fixed (CLEANUP.md K6 to K14).**
  - **One click:** Simple's **Tidy it up** checks the scan and adds the steps
    it calls for, in one undo. On a raw test scan of 257,850 points it took
    the table, the specks, a doubled layer and the marker dots in about 20 s.
  - **Operations:** stray points; loose pieces by an isolation rate, a piece
    kept or taken by a click; the base the part stood on, found or picked
    with three points; overlapping layers where passes did not line up; the
    points smoothed, never past a limit; simplify, evenly or keeping detail.
  - **Marker dots, by shape, by colour or as the holes a removal left:**
    listed and ringed to keep or leave, one added by a click, each cut out
    and filled flat in the colour round it. A drilled hole is left.
  - **Engineer:** any step's numbers in a form, changed afterwards by a
    click on it. "Find" shows the pieces, coloured, the dots and the scan
    check. Brush, piece, grow, shrink and select all (Ctrl+A) are added.
  - **Speed:** on 2.2 million points, the check takes 19 s and one click
    49 s.
- **Clean the scan, its first part (CLEANUP.md phase 0).** "What is it for?"
  has a new answer, **Cleaning the scan, no CAD**. Such a job models
  nothing. It reads every scan dropped with it at full density: point
  clouds, and meshes as their vertices. It writes `{name}_clean.ply` and
  opens a workspace of its own in place of the part's view.
  - **Select and delete.** Select with a rectangle or a lasso; Engineer adds
    a polygon, "Through" and Keep only. A selection is sent as its shape and
    camera, and the service applies it to every point, not only the 600,000
    the view holds.
  - **Look at the scan.** Colour it by its own colour, height, scan, point
    spacing or roughness. Engineer adds a cutting plane moved and turned by
    a gizmo (three.js TransformControls), and two scans side by side to pick
    matching points. Zoomed in, the view loads the points of the place it
    looks at.
  - **Every step stays editable.** Each delete is a step in a list that can
    be switched off, moved, taken out, undone and redone. A list can be
    kept by name, five at most. The scan files are never changed.
  - **Revo Scan's keys:** V, M, U, L, C, Delete, Esc, Ctrl+Z, Ctrl+Y,
    Ctrl+Shift+I, Ctrl+Shift+T.
  - **Fast on large scans.** On 20 million points a step takes about 3 s with
    the PLY written, a selection over every point 2 s, and the run peaks
    under 1 GB.
  - **Colour and intensity kept.** Every point-cloud reader now keeps them
    where the file has them: PLY, the text formats (their columns told
    apart, PTS's intensity too), PTX, PCD, LAS and E57.
  - **For testing:** `server/bench/rawclouds.js` makes raw clouds with the
    truth known. Each holds a table or turntable, a clamp, specks, a doubled
    layer, raised 3 and 6 mm marker dots or the holes a marker removal
    leaves, or a part in two pieces at a known pose.
  - The routes are in docs/api/http.md under "A cleanup". Everything is in
    ten languages.
- **A version's file put back is known again as unchanged.** Going back to
  a version copies its files' dates to whole milliseconds. Before, each copy
  lost up to a microsecond on Linux, and now and then a file read as changed
  and was copied into the next version instead of shared with it. The
  versions test failed on CI about once in two thousand runs because of it.
- **The Banana Scan engine can be updated without a new installer.**
  Settings → Updates → Banana Scan engine → "Install an engine update…"
  takes a `.s2c-engine` file made by `scripts/engine-package.mjs` from the
  pinned engine. The package is signed with the update keys and every file
  is checked. An unsigned one installs only after a warning. Installed
  engines are kept outside the install folder, the app switches to one once
  no scan runs or waits, and it goes back to the engine before if the new
  one does not start. Each engine keeps its own complete source. See
  docs/engine-updates.md.

## 0.11.7 — 2026-11-29

- **Banana Scan moved to e3df7e8: a freeform part's patches no longer fold
  at their corners.** Banana Scan pull request 54. The region layout gave
  some patches a corner whose sides ran straight on, and the patch folded
  there; now every corner turns. The moulded grip exports with 593 edges
  of three triangles or more where it had 4,398, still with no open edge.
  The fridge bracket builds as before on the built-in route (84.7 % within
  tolerance).
- **Banana Scan moved to a46050a: a freeform part's STL is closed.** Banana
  Scan pull requests 52 and 53. A patch network's faces, and a fitted
  surface's, are now made of their own control nets; they used to be
  refitted by the kernel, which folded them back at their edges, and the
  mesher drew the folds in slivers. The moulded grip that hit this today
  exports at the normal resolution in 6 s: 301,408 triangles where it had
  1,083,353, no open edge where it had 439, and 4,398 edges with three
  triangles or more where it had 35,362. A freeform body's region no longer
  reads a negative number of holes. The fridge bracket builds as before on the
  built-in route (84.7 % within tolerance).
- **Banana Scan moved to 2ffe0af:** two changes from ScanRuler 0.11.3
  (Banana Scan pull request 51). The best fit no longer stops up to a
  millimetre short on a flat part compared with its CAD, and GLB files, which
  phone scanning apps share, open as a scan, in colour. The fridge bracket
  (84.7 % within tolerance) and the bench plate (8 of 8 sizes, 94.8 %) build
  exactly as before on the built-in route.
- **A part whose STL the CAD kernel cannot mesh finer no longer fails.** Where
  the STL came out open, the export tried finer resolutions, and on a face that
  meshes to slivers the kernel did not answer them in five minutes; each
  request after waited behind it, and the last failed the whole run, its STEP
  already written (a scan's 856,000-triangle STL, a quarter of them slivers at
  one end of a loft). Now the first resolution not answered ends the trying,
  the usual STL is kept from a copy with a warning and no 3MF, and an open
  mesh already over 300,000 triangles is not tried finer at all.
- **The AI model's own tolerance counts a little, for a watertight part.**
  With no tolerance given, the model chooses its own T from the part's process,
  and may go looser than the run's (a moulded grip at ±0.25 mm against ±0.1
  mm); its in-run check graded at that, but the verdict always held the run's T.
  Now the part is judged at the model's T up to 1.5× the run's (±0.15 mm for
  ±0.1 mm), and only when its STL comes out watertight; otherwise at the run's
  T, with a warning saying why. A tolerance you give is never loosened. The
  model is told so in its brief, and the report says when a part was judged at
  the model's T.

## 0.11.6 — 2026-11-29

- **Loose sheets of scan taken off the surface.** A scan can carry a patch
  meshed a little off the part's surface and never joined to it: a toy grip
  had one 15.5 mm across lying 2 mm over a surface that was whole beneath it.
  Removing islands took only specks (a hundredth of the part across), so the
  sheet stayed and every fit near it read a second skin. The repair stage
  now removes a piece where each of its points has the part's surface within
  a few millimetres, the part's surface there has no open rim of its own, and
  such pieces hold under 2 % of the scan. A piece of the part the scan left
  apart, such as a bore's wall cut off by a rim the scanner missed, has the
  gap beside it and stays. The specks are now removed at a hundredth of each
  scan's size, set on every run: before, a size given once stayed in the
  engine for the scans after it.
- **Texture smoothed away.** Prepare the scan → Smooth has a fourth level,
  "texture away", for a textured or lettered surface (a grip's stipple, a
  moulded logo): bumps up to 3 mm across are taken down to the surface under
  them, no point moved more than 0.8 mm. The other levels keep sharp edges;
  this one cannot, since a logo's steep sides read as edges, so the part's
  own sharp edges round off by up to 0.8 mm too, and the run's preparation
  steps say so. On the toy grip, the scan's typical roughness over 3 mm
  halved (0.090 to 0.049 mm).

- **An API reference.** `docs/api` documents every way to drive the app from
  outside its window: the MCP server for your own AI agent (each of its 16
  tools and their inputs), the HTTP service (every route, its body and
  answer, the event stream, the token), and the `scan2cad` command line
  (options, JSON output, exit codes). A test keeps it matched to the code:
  a route, tool, input or option added without its entry fails it.
- **A CAD export's close levels kept apart.** On an STL exported from CAD,
  whose faces lie exactly at their heights, the built-in route now reads two
  flat faces more than the tolerance apart as two levels, however near: a
  small lever's tab underside 0.24 mm below a step, a counterbore's floor
  0.14 mm below the face beside it were each merged into the other before.
  On that part (19 × 36 × 10 mm) the model went from 96.6 to 98.3 % of its
  surface within ±0.1 mm of the true shape, every size within tolerance (7 of
  8 before; the tab was 0.25 mm thin). Scans read their levels as before.
- **A CAD export's slab cut off its slope.** Each slab of a stacked part is
  drawn from a cut through it, at its middle. Where a chamfer reaches past
  the middle, the outline there is the slope's, pulled in from the wall, and
  the chamfer read after only takes material off. On a CAD export the cut
  now moves to the height in the slab where its walls stand upright, and the
  chamfers are read on the edges that leaves. It moves only past slopes
  facing away from that height: a ramp on a slab's upper part faces the
  other way, and a cut below it would leave the ramp out. On the same
  lever, its nose (sloped above and below) came within 0.26 mm of the true
  shape (0.76 mm before). Scans are cut as before.
- **A CAD export's outlines fitted to a third of the tolerance.** Its cut
  lies exactly on its facets, so the fit, left to judge by the points' own
  scatter, took a round's facets for an arc at one height and for dozens of
  short lines a millimetre away, or crossed itself: the lever's slab came out
  in 23 pieces or 189. Fitted to T/3, every height gives the same clean
  outline in about a second, and the lever builds in 5½ minutes (21 before),
  99.4 % within ±0.1 mm. A slab whose outline so fitted makes no face (the
  M12 charger's round pegs, each two arcs 0.02 mm apart) is fitted again as
  before; that part builds as it did.
- **The bench scores a CAD export against itself.** A reference may name its
  STL as `truthMesh`: fit, cover and volume are then scored against that true
  shape, as for a synthetic part.

## 0.11.5 — 2026-11-27

- **Rounds read as flat strips.** A round face the scan's segmenting cut into
  narrow flat strips side by side (a sheet's bend, a small round, a bolt
  hole's wall) is now read as one round face: the strips square to one axis,
  each as flat as a piece of that round so wide would be. The sheet corner's
  second bend is found, so its blank is corrected both ways: 60.44 × 50.39 mm
  against 60.16 × 50.16 true (62.57 across the unread bend before). The
  bench knob's pilot holes are read too (R1.25), and its shell fits 99.9 %
  within ±0.1 mm at the step that gave 98.6 %; the fridge bracket is
  unchanged at 84.7 %.
- **Halves through a bore.** A part is now mirrored through a plane that runs
  through a bore's axis (not a boss's, nor a shaft's), the bore drawn as half
  its circle: a circle or an arc across the mirror plane is cut to its arc on
  the kept side, and an extrude picking its region by key is given the point
  inside it. The bench plate: mirrored through its bore and drawn as half at
  the same 99.4 %, 8 of 8 sizes.
- **Cut to a surface, in seconds.** "Cut the part to this surface" no longer
  splits the part by the surface: the surface is thickened outward into a
  slab, trimmed to a prism round its region, and cut from the part. On the
  moulded cover's finished model it takes 10 to 15 s where the split gave up
  after five minutes, at the same fit (99.2 → 99.3 % for one surface).
- **Bosses that lean.** A boss inside a moulded part read off the scan as a
  cone is drafted as it leans, about the level its size was read at. A made
  cover with two bosses drafted 1.5°: both diameters within 0.004 mm at two
  heights, 99.9 % within ±0.1 mm.
- **Turned pieces and bent bars on a sloping face.** A piece standing square
  to a sloping face is now read as turned (or as a bent bar) about a line
  square to the face and built as cylinders on planes square to it, not only
  on faces square to X, Y or Z. A made wedge with a stepped pin on a slope
  that leans two ways: Ø12.02 and Ø8.06 against Ø12 and Ø8, the part 47.3 →
  76.1 % within ±0.1 mm.

- **A symmetric part drawn as half.** Where a part is built as half and its
  mirror, each sketch the mirror plane runs through is now cut at the plane
  and closed along it, so its sizes are one side's and a change is made on
  both; a sketch that fits the scan worse as half stays whole. The bench
  block: two of its three level sketches halves, 11 of 11 sizes and the fit
  unchanged.
- **Turned parts' grooves.** A turned profile is fitted again in finer pieces
  where that fits the scan better: a groove with its small rounds is no longer
  one wide arc. The Artec gear's hub: 26.5 → 30 % within ±0.1 mm, the whole
  gear 48.1 → 51.7 %.
- **A gear's root rounded.** A gear the app builds is tried with its tooth
  roots rounded, from 0.38 modules down, and the best kept where the part fits
  better: the Artec gear reaches 53.3 % within ±0.1 mm.
- **Banana Scan moved to 68a82e3:** its gear feature takes a root fillet
  (pull request 49), and it has an API reference written from its commands
  (pull request 50, documents only).
- **Make a feature here on a freeform surface.** "Cut the part to this
  surface" in the Faces list fits a surface through the scan's points there
  and cuts the part to it within its outline. On a complex moulded part the
  engine may give up after five minutes; the part is then left as it was.
- **Sheet metal bent two ways.** A flat pattern whose bend lines lie at angles
  to each other (a tray's sides) is now corrected to the blank too, each bend
  from the flange the skin was laid out from. A new bench part, a sheet
  corner bent up along two edges: 96 % within ±0.1 mm, though only one of its
  two bends is read off the scan yet.

- **A lump on a sloping face.** A piece of the scan that no profile makes,
  standing on a face that slopes, is now a freeform surface on it, the profile
  cut off at the face (before, only on faces square to X, Y or Z). A new bench
  part, a wedge with a moulded lump on its slope: 79.2 → 99.8 % within ±0.1 mm.

- **A broken part made whole without an AI model.** "Broken: rebuild it whole"
  now works on the built-in route too, where the part is the mirror of itself
  across a plane through a bore or boss, or the scan's symmetry plane: the side
  that did not break is mirrored back. The bench link with one eye snapped off:
  all 6 of its sizes within ±0.1 mm (3 before), its volume within 0.8 %
  (34 % short before). The report says how much is made up, not measured.

- **Freeform surfaces in the Faces list.** A curved surface with no one axis is
  one face, coloured in the 3D view and listed as "Freeform surface". On the
  domed cover, 96.5 % of the scan's points now lie on a face.
- **A boss made from a face keeps its holes.** Make a feature here no longer
  fills a bore that lies inside the boss's circle; the bore is cut through it again.

## 0.11.4 — 2026-11-25

- **A sketch on a new plane.** Features → New sketch draws on one of the part's
  planes at a height, and "Sketch here" in the Faces list on a face of the scan,
  with the scan's outline under it to draw by or to start from. What is drawn is
  added to the part or cut out of it when the part is updated.
- **The Claude Desktop extension connects.** Claude Desktop said "Server
  disconnected" a second after starting it: the server was handed an input that
  carries nothing there. One already added keeps the fault: add it again from
  Settings → AI model.
- **More moulded parts.** Round covers, their walls fitted on the scan; bosses
  with their pilot holes; ribs that lean; rounds at the ribs' feet. A made round
  cover with two ribs and two bosses: 99.9 % of the scan within ±0.1 mm, 5 of 5
  sizes.
- **A moulded part of several hollow boxes:** the fridge bracket is an arm open
  underneath on a plate open behind, each outside and inside drafted as it
  leans, 41 flat faces and axes in place of 116: 84 → 84.7 % within ±0.1 mm. Its
  angle check counts more off than the slabs did (17 of 40 against 11 of 80).
- **Make a feature here.** The Faces list makes a bore a hole, a boss a boss, a
  flat face a cut, and turns a cone or a sphere about its own axis.
- **The sketch editor** draws curves through points and construction pieces, and
  makes a piece construction, or outline again.
- **A slow machine's readings are waited for,** four minutes instead of 40
  seconds, and one that fails is a warning on the part.
- **A mirrored half and a fitted roof in the CAD scripts.** A part built as half
  and its mirror is cut and mirrored there too, and a roof fitted to the scan is
  the same surface, to 0.5 µm. A domed cover is rebuilt with nothing left out:
  the bench housing within 0.0004 % of its volume in Fusion and 0.06 % in
  FreeCAD; the mirrored block and bracket exactly in both.
- **The SOLIDWORKS macro put right by the API's help:** a one-sided cut ran the
  wrong way, a shell's faces were marked wrongly, a join was given its bodies
  wrongly, and a sketch facing down was extruded up. Still not run in
  SOLIDWORKS.
- **The Fusion add-in takes every step again.** It refused parts with drafts,
  shells or copied bodies ("The part's steps could not be read") though it
  could build them, and would have mirrors and fitted roofs. Get it again from
  Help → Guide. A step it does not know is now named, and it says to do so.
- **One icon on Windows.** The title bar, the taskbar, the tray and the .exe
  show the same picture. The open window's was one 512 px picture Windows
  shrank until its lines broke, the tray's a blur; up to 48 px it is now drawn
  at each size, its cube larger in the tile.
- **Scan preparation no longer stops over round edges.** Cones and spheres are
  looked for only where the scan's strips could be one, and no longer than half
  a minute or so. A round moulded cover: 330 → 43 s; the fridge bracket 56 →
  15 s; every other part's faces exactly as before.
- **A wall drafted under 1.5° is read as a cone** where the scan shows it most of
  the way round: the round cover's walls at 1.01° and 1.00° (drawn at 1°).

## 0.11.3 — 2026-11-25

- **The inside of moulded parts.** A cover whose walls the scan shows on both
  sides is made as it was designed: its outside drafted as the walls lean, its
  roof flat or a surface fitted to the scan, its edges rounded, hollowed to its
  wall, its ribs put in. The wall is a parameter. The bench housing: 74.2 →
  99.3 % of the scan within ±0.1 mm, 6 → 8 of 8 sizes; a made tray with round
  edges, a flat roof and a rib that ends free: 100 % and 8 of 8 sizes. A cover
  whose outline the scan leaves open stays with its profiles (the fridge
  bracket), and the inside's own rounds are not read yet.
- **Drafts and shells in the CAD scripts.** The FreeCAD, Fusion and SOLIDWORKS
  scripts lean a part's faces and hollow it, so a moulded part with a flat roof
  is rebuilt whole. Run in FreeCAD 1.1, the made trays come out at the engine's
  volume to 0.01 mm³; run in Fusion 2706, within 0.013 % (a rounded corner
  leans there at one radius, not as a cone). Not yet run in SOLIDWORKS. A roof
  fitted to the scan is still left out, and named.
- **Holes along a measured axis in the CAD scripts.** One square to the part's
  axes is drawn as a circle and a cut, its diameter there to change; Fusion and
  SOLIDWORKS left it out. The bent bracket's holes and the trays' come out in
  FreeCAD and Fusion.
- **No false angle on a face read with a stray.** A face's sides are told from
  the readings that agree; a reading of the face beside it no longer makes a
  straight face read as tilted (the bench bracket: one face 0.58° off, now
  none).
- **A thread must be sure to be cut.** Its teeth as deep as a thread's, its hand
  plain and its turn the same all round: the M12 adapter is no longer read as
  having a "#6-40 UNF" its scan does not show.
- **A closed STL where one can be had.** A part whose STL comes out open is
  written again finer, then coarser, and the first that closes is kept (the 3MF
  at the same). One that closes at none is said so plainly.

## 0.11.2 — 2026-11-24

- **Round bars bent in any planes.** A hook or a handle standing on a flat face
  is swept along its centreline whichever ways it bends, both its feet in the
  part where it has two. A made plate with a Ø6 bar bent in two planes: 90.7 →
  100 % of the scan within ±0.1 mm; a handle of three bends: 100 %.
- **Gears with windows or a keyway.** A gear whose spokes or windows repeat
  round it is read by its rim, its hub is turned through a spoke, and its
  windows and its bore's keyway are cut through it. A made spur gear with four
  windows and a keyway: 98.5 % of the scan within ±0.1 mm with its teeth drawn
  as an outline → 100 %, its teeth a gear with its numbers as parameters.
- **Cones and spheres among the scan's faces** (Engineer → Faces, and the AI
  model's brief): a made dome of R12 and cone of 40° read to 0.01 mm and 0.01°.

- **The report in the app's language.** The written report's headings, labels,
  verdicts, table heads and main statements, and the scan check's warnings on
  the page and in both reports, are in the app's language. How the part was
  built, the engine's readings and the activity log stay in English.

- **The part's picture on the printer's screen.** A sliced job has the part's
  picture in it, at the sizes the printer's profile asks for; a Bambu's has
  none yet.
- **A file on a printer is never written over.** Sending a sliced job takes the
  next number where the printer has a file of that name: printers replace one
  without asking. Sending was tried on a real Klipper printer (a QIDI X-Plus
  4): the file arrived whole and nothing started.

- **Small windows.** In a window under 860 px wide the first run's setup was a
  strip 52 px high: it has the window now. The More files menu scrolls where
  it is longer than the window, the More tools menu no longer runs off its
  left edge, and the list of parts keeps room for two parts in a low window
  while something builds.
- **Easier to read.** The examples in empty boxes, the warning and update
  chips, the tool that is open and a finished setup step are dark enough to
  read (4.5 : 1), in both themes. Every window has a name for screen readers.

- **Fixed: a part sliced at a hole drilled across it.** The built-in route took
  the top and bottom of such a hole for flat faces and cut the part into slabs
  there: the hole came out as a square channel, and the STL could be left open.
  Its wall is no level now, nor in the measurements the AI model is told, and
  the slab is cut clear of it and the hole drilled round after.
  - The bench shaft: 96.4 → 99.9 % of the scan within ±0.1 mm, all 6 sizes,
    and its STL, open at 306 edges, is closed. The bent bracket: 98 → 99.7 %,
    all 7 sizes. The other six bench parts, the M12 and the fridge bracket come
    out as before.
- **Fixed: an end the scanner did not see** is read where the walls stop all
  round, not at a stray edge of a second pass; an edge the scan reads as both a
  round and a bevel is built both ways and the better one kept. The bench
  block: 8 → 11 of 11 sizes.
- **Fixed: a thread on part of a shank** is cut on that part, in step with the
  scan; its plain stretch stays plain. The bench bolt: 92.9 → 98.7 % of the
  scan within ±0.1 mm, all 7 sizes.

- **A moulded part drafted in one piece.** Where the scan leans the walls, the
  built-in route drafts the makings that fit nearly as well before it chooses
  one: slabs fit better upright, and their split walls cannot lean. The bench
  housing: 64 → 74.2 % of the scan within ±0.1 mm, 3 → 6 of 8 sizes.
- **Angles read on the face, not on its edges.** Readings on a face's edges
  tilted narrow ones by a degree they do not have, and a face under 1 mm wide is
  said to be too narrow to read. A side of 2 to 4 mm is squared where the part
  still fits and its mesh still closes. Off the ±0.5° on the bench: the housing
  75 → 0, the bent bracket 12 → 1.
- **A thread in step with the scan's** wherever it starts: the bench bolt
  98.7 → 99.8 %, its 20 mm of thread 19.97 mm long.
- **The repair of a scan with bores is quick** (D22): its other holes are filled
  in a few calls, not one each. And bores past the 40 holes the engine lists are
  no longer filled in.
- **STEP as AP242** where Settings asks for it, and **a K-factor** for bent
  sheet (Settings → Pipeline).
- **Hints and axes for your own AI agent:** `scan2cad_hint`, `scan2cad_axes`.
- **Banana Scan moved on** to 04502a8: its CAD kernel is occt-wasm 5.18, its
  STEP export can write AP242, and a thread is wound at the phase read off the
  scan.

## 0.11.1 — 2026-11-24

- **Slice and print.** A finished part is sliced by the slicer on this computer
  — OrcaSlicer, Bambu Studio or PrusaSlicer, with your own printer, process,
  filament and bed plate — and the window says how long it takes, how much
  filament, and the bed's temperature. Then it is sent to a printer on your
  network, or the sliced file is saved.
  - Settings → Printers: OctoPrint, Klipper (Moonraker), PrusaLink, and Bambu
    Lab in LAN mode (its storage; started on its screen). Nothing is sent until
    Send, and nothing starts unless you tick it and say yes.
  - A printer's key goes to its own address alone and is kept as the AI keys
    are; http:// only within your own network; a Bambu that shows another
    certificate than before is given no access code. A job sliced for another
    printer, or before the part changed, is not sent.
  - The slicer's settings are only read. Sliced for real with all three
    slicers; sent to pretend printers, not yet to a real one.

- **Rounds whose radius runs along their edge.** The built-in route reads the
  radius along each edge and, where it runs evenly from one end to the other,
  builds it so, with a parameter for each end. It also tries a profile with
  its corners left sharp and their rounds read along the part: drawn as arcs,
  a casting's running corner is right at one place only.
  - On a made scan of an L bracket with corners running R2 to R6 and R1 to R4:
    both read to the numbers they were made with, and 99.7 % of the scan
    within ±0.1 mm in 21 faces, against 95 % in 109 (five stepped slabs). On a
    block's rim, R1.5 to R5 read and built.
  - The FreeCAD macro builds them: on that bracket exactly the STEP's solid.
    The Fusion script and add-in write them too, not yet run in Fusion; the
    SOLIDWORKS macro names them as left out.
  - The rounds are taken back where the part fits the scan worse with them.
  - Needs Banana Scan 5a15ea7: straight inside corners are read for their
    rounds, where the fillet at a wall's foot read as a sharp edge. No chamfer
    is added on one: the bevel read there is a leaning wall's foot (the M12's
    recess, which stays 97.7 %).
  - The scripts made a chamfer of two distances one of one; they now name it
    as left out.

- **Profiles where they fit, a freeform body where they stop.** Where the
  built-in route's profiles fit under 90 % of the scan, it looks for what
  stands on one of the part's flat faces and no profile makes. The base is
  built by itself, with its parameters, holes and any boss beside the piece,
  and the piece is joined to it: cylinders where it is turned, with the thread
  read on them; else a freeform body fitted to the scan there. Kept only where
  the part fits at least 3 points better.
  - A made plate with a bent arm on it: 76.7 → 99.4 % of the scan within
    ±0.1 mm; with a boss beside the arm, 81.4 → 99.4 %.
  - The bench's hex bolt: 58.1 → 92.9 %, a hex head and a Ø9.94 × 25.05 mm
    shank with its M10 thread.
  - A freeform piece has no dimensions of its own, and the CAD scripts name it
    as left out; they make the base and the steps after it, where they lost
    both. Draft and mirroring are not tried on such a part.
  - Not for a part moulded all over, an open scan, or a piece with a hole
    through it: those come out as before.
- **A part beyond the profiles is tried as one freeform body** over the whole
  scan before the automatic surfaces, which seldom close.
- **Fixed: a hex head taken for a gear.** 0.11.0 read the bench bolt's head as
  six teeth and so passed over the profile that fits it: 58.1 → 42.3 %. Teeth
  whose profile shift no gear is cut with are no gear now, and where teeth read
  make no gear on the part, the profiles passed over are tried after all.

- **Settings and presets moved to another computer** (Engineer). Settings →
  Save to a file… and Read from a file…: the settings, presets, prices,
  scanner calibrations and the report's name and logo. Keys and their
  addresses, folders, the language, the update address and what was agreed to
  stay on their own computer; a file naming another AI model is asked about
  before anything is sent to it.
- **Long part lists stay quick:** 200 parts are drawn at once, with Show more
  below. With 2,000 the list took half a second to draw at every event; now
  0.05 s.
- **Save all as a zip no longer holds the app up:** the zip is sent as it is
  made, instead of being made whole in memory first.
- **A half-written line no longer empties a part's activity log**; it alone is
  left out.
- **Settings fits a small window:** at 760 × 560 the buttons were cut off and
  there were two scroll bars. Link text in the light theme is dark enough to
  read on grey, and the page has a main heading for screen readers.

## 0.11.0 — 2026-11-23

- **An outline's fit has a time limit.** The built-in route gives each fit of
  a cut 120 seconds. One that runs out is tried once more without the relations
  between its pieces, and then that outline is left out and the log says so;
  after two on one axis its levels are given up. Needs Banana Scan 4278c0a;
  an older engine fits as before, with no limit.

- **A sketch editor over the scan's cut.** Features → Edit the sketch
  (Engineer) opens a sketch's lines, arcs, circles and curves on its sheet, the
  scan cut there behind them: green within the tolerance, red off it. Drag
  points and pieces, draw lines, rectangles, circles and arcs, trim, round a
  corner, put a piece on the scan's cut, give and let go of relations and
  dimensions, undo and redo. Each step is solved in well under a second, and
  Check the part measures the whole part against the scan. Done keeps it with
  the other changes until Update the part; Live shows it in 3D.
  - Rounding a corner moves a side's length to the corner, as a drawing
    dimensions it, so the outline keeps its size.
  - A step that cannot be solved, or would leave a piece with no size, is
    refused with the reason.
  - The cut's height is the sketch's own, or a little off it where the scan
    follows the sketch better there (a sketch lying on a face); it can be set.
  - Needs Banana Scan 5ed1670: a piece moved by hand stays where it was put. It
    also solves a sketch's separate pieces apart, so a plate with 160 holes is
    sketched in seconds where its sketch was refused, and a drilled hole's cut
    is one circle.

- **Numbers changed live against the scan.** Features → Live (Engineer) keeps
  the part open in the engine: each number changed shows in the 3D view in its
  colours against the scan, with the fit before and after, in a few seconds (a
  gear's own numbers take the kernel longer, about 20 s). Nothing is kept or
  exported until Update the part; a job that needs the engine ends it, the
  numbers typed left as they are.
  - A change that would leave out a feature the part has (30 teeth on a gear
    that cannot hold them) is refused and says why, live, when tried and when
    updated; it used to make a closed solid without the feature.
  - The view's colours are split evenly over the part: past the drawing limit
    later faces stayed coarse and blotchy.

- **Gears read off the scan and built as gears.** The built-in route now
  finds an involute gear by its teeth and reads its numbers: the tooth count,
  module, pressure angle, helix and its hand, profile shift, the tip and root
  diameters and the face width. The hub is turned about the gear's own axis,
  the teeth the profile drew are cleared, and a gear is built there, its
  numbers parameters (`teeth_gear`, `module_gear` …). A broken tooth on the
  scan is whole on the gear, and the report names it.
  - A standard module is named only where the scan bears it out; otherwise
    the report says "as measured", at 20°.
  - Teeth that are not involutes (a sprocket, worn teeth) stay with the
    profiles.
  - The CAD scripts name the gear with its numbers for the program's own gear
    tool; the STEP has it.
  - Grooves between teeth are no longer drilled as holes. On any part, a hole
    read off the scan must be whole or nearly round, or close all the way
    round at some depth: four false ones on the Artec gear are gone, and the
    other parts and scans tried keep every hole they had.
  - On a made scan of a spur gear with two damaged teeth: module 2 at 20° read
    back, tip Ø52.03 (52 true), root Ø42.97 (43), 98.6 % of the scan within
    ±0.1 mm. On Artec's helical gear scan: 48 % within ±0.1 mm and 77 % within
    ±0.25 mm, where the route reached 12 %.
  - Needs Banana Scan cd76501 (the gear reading and feature; also a freeform
    body over a region of the scan, and a varying round's radii as parameters).

- **Point clouds with a side never scanned** (a fix). A cloud the wrap could not
  close was closed by its normals, and the surface guessed across the side it
  lay on was then measured, fitted and scored as if it had been scanned. It is
  left open there, as a mesh of it would be, and the report says how much; gaps
  between passes are still closed, and bubbles inside the part go. The bench's
  clouds at ±0.1 mm: the plate 74.7 → 97.7 %, without normals 74.9 → 97 %, the shaft 93.5 → 96.4 %.
- **Plates with many holes** (a fix). A section with more than about a hundred
  holes lists past the engine's answer limit, and the built-in route took the
  stub for the answer and filled the holes in: long answers are read whole.
  Rounds read off a large part are seen now too, and a bent bar swept through
  one leaves it the edges it can keep (the M12: both hooks, 97.9 %).
  With the engine's separate solving (Banana Scan 6f9a5d9, in this build), a
  plate of 160 holes goes from 65.5 to 100 %, its holes one 16 × 10 pattern.

- **Versions of a part.** Each time a finished part is changed or built again
  it is kept first, files and all. ⋯ → Versions lists them, with a picture, how
  each came to be and its fit; go back to any at once (no engine, no AI model;
  the part as it stood is kept as a version), save any one's STEP, or pick two
  and see them side by side.
  - The first is kept and the last ones, 20 at most; a file that did not change
    is kept once. Settings → Storage can clean them up (off unless you tick
    it). A change only tried keeps none.
  - Comparing runs, and the CSV, no longer give a changed part's time as the
    time since it was first built.

- **Keys, and several parts at once.** Ctrl+O adds a scan, Ctrl+S saves the
  part, Ctrl+, opens Settings, / searches the parts and F1 opens the guide. In
  the list of parts, up and down, Home and End go through it, and Delete asks
  to delete. Help → Keyboard lists them with the 3D view's own; the desktop
  app's menus show them.
  - Select, in the list, now also saves the parts' STEPs into a folder you
    pick (over nothing that is there; in a browser, as a zip), builds the
    parts again, and gives their results as a CSV: name, share within
    tolerance, rms, cost, time and model.

- **Two faults in the built-in route and the brush** (fixes).
  - A point cloud could hold the built-in route for as long as you let it: the
    scatter of a part's own underside was cut in two and its tail read as a
    level, and the cut there fell into 473 outlines. An end's scatter is the
    end's, whole, and a cut of more than 300 outlines is left out and said.
    The cloud that hung is built in 400 s; the levels of the M12, the fridge
    bracket, the block and the bolt are as before.
  - The brush cost every run an export of the scan's points (8 s at 1 million
    triangles), marks or none. They are made when Prepare first asks for them,
    of the points the run has written anyway (0.2 s at 364,000 triangles).

- **Brush away what is not the part.** Prepare (Engineer) has a brush and a
  lasso beside its box: paint over putty, a clamp or a second part, or draw
  round it, and it is left out of the next run. Marking or taking back, the
  brush's size on a slider, Undo, Clear, and the share marked beside them.
  - Both take only what you see; "Through the part" takes what lies behind as
    well. The marked points show in red on the scan as it was opened, so
    marks can be taken back after a run too. Ctrl turns a stroke round, the
    arrows aim the brush and Space paints.
  - The marks are kept with the part through a restart, a retry and a run
    with another model, whatever its axes, units, caliper readings or
    calibration. What is marked is gone before the scan is aligned, modelled
    and measured against; the log, the report and the inspection PDF say how
    much. Your file is not changed.
  - For meshes and point clouds (cut off the skin meshed from the cloud).
    Marks made on another scan are dropped, and said; marking more than 95 %
    of a scan is refused.
  - A plate scanned with two lumps of putty on it: 91.9 % of the scan within
    ±0.1 mm with them left in, 100 % with them brushed away, as from the
    plate scanned clean.

- **Small hardening and fixes.**
  - The engine's token is made at each launch and no longer kept on disk. An
    installed app no longer takes the service's token from its environment
    (`SCANLOCAL_API_TOKEN`), unless started with `--devtools`. Its windows do
    not follow a redirect off the app, and a page opened from a file has no
    more rights than in a browser.
  - A damaged API key entry in the settings no longer stops the start. A PLY
    whose header promises more points than the file holds is refused before
    memory is set aside for them. A model name that reads as a switch is
    never handed to LM Studio's command line.
  - A scan named on the command line while the app already runs is looked for
    in the folder it was named in. The newest Cura is found by its number
    (5.10 after 5.9). "Open with" lists PCD, PTX, LAS and E57 files on Windows,
    and point clouds on Linux (the .deb).
  - A model download whose first check came late could miss that its
    connection had slowed to a crawl, and wait on it.

- **Scanner calibration.** Settings → Scanner (Engineer) saves a part to
  print, as a 3MF or STL: a frame of posts with seven balls at different
  heights and a flat-topped tower. Measure it with calipers (six readings),
  scan it, and choose the scan: the app finds the balls, works out the
  scanner's error with its uncertainty, and keeps it under the scanner's
  name and date. The printer's own errors are in the readings, so they do
  not count against the scanner.
  - One scale in every direction, unless the axes of the scan's file differ
    by more than their uncertainty and the part lay square to them: then a
    scale for each axis, which holds for a scanner that keeps its axes from
    scan to scan. The page says which and why, and either can be chosen.
  - New scans take the calibration set there, or the one picked under
    "Details for the next scan". It is applied before anything is read off
    the scan, and hints, boxes and caliper readings stay on their spots.
    Caliper readings taken on the part itself go before one scale.
  - The report, the inspection PDF and the results page say which
    calibration was applied, its factors and their uncertainty.
- **Check for updates, and betas.** Help → "Check for updates…" checks at
  once and says what it found: the latest version, a new one that is ready
  (with what changed, and a button to restart into it), or why it could not
  check. Settings → Updates → "Versions to take" is Stable, or Beta for
  versions still being tried out, which are signed and checked the same way.
  Back on Stable, a beta that was downloaded but not installed is deleted.

- **The AI model's file guard, tighter.** A relative path the model gives is
  now always the job's own: it goes to Banana Scan as the full path that was
  checked, where Banana Scan took it from the folder it last opened, which
  could be another part's. Paths that climb out with "..", and several ways
  to slip one past the check, are refused, and the model reads files in the
  job's folder only. Which tools take a file, or open another scan, is read
  from Banana Scan's own tool list, so a newer engine's tools are covered as
  they come; a test stops a newer engine until each new one was looked at.
- **No more loose files in the jobs folder.** A file Banana Scan writes
  without being told where goes into a folder of its own in the app's
  config folder, cleared after a day. Files already there are left alone.

- **A bent sheet's flat pattern.** For a part made from sheet, the run now
  writes `<part>_flat.dxf`: the blank a press brake folds into the part, with
  each bend line drawn edge to edge and marked up or down, its angle and its
  inside radius. The bends are read off the scan, the sheet's skin laid out
  flat from its largest flange, and the skin shortened (or lengthened) at
  each bend to its neutral length with a K-factor by DIN 6935's rule of
  thumb, which the report states. On a scanned L bracket, 2 mm thick, the
  blank came out 68.26 × 50.1 mm against 68.17 × 50 true. Bends that are not
  parallel are drawn on the skin as laid out, with the correction each wants
  in the warnings. A part cut straight through still gets its outline to cut.
  Needs Banana Scan 92c2c64 (the skin of a bent sheet, points on its pattern).

- **A Fusion add-in, in place of running scripts.** Help → Guide has it to
  download ("In Fusion, without running scripts"): unpacked and added in
  Fusion's Scripts and Add-Ins, it puts two commands under Utilities →
  Add-Ins. *Build a Scan2CAD part* lists the finished parts of the running
  app and builds the chosen one in the open design, as a component with its
  sketches, features and parameters. *Update Scan2CAD parts* builds again, in
  their place, the ones that have changed in the app since. It runs the same
  steps as the part's Fusion script, sent to it as data and never as code,
  and finds the app and its token in the file the `scan2cad` command uses.
  Tried in Fusion 2706.1.17: three bench parts came out exactly as their
  STEPs; what the steps lack is named when a part is built (ROADMAP D2).
- **The Fusion script runs.** `<part>_fusion.py` stopped at its first line
  of steps (`name 'null' is not defined`): they were written as JSON, whose
  `true`, `false` and `null` are no Python. Parts made before this need to be
  exported again for a script that runs; the add-in builds them as they are.
  Expressions now say mm on their bare lengths, which Fusion read in the
  design's own unit, and a sketch plane is checked to lie where its sketch is.
  A hole pattern is cut with all its cylinders, not the first alone; outlines
  drawn over each other keep every piece; a revolve is no longer refused; a
  blind hole has a flat bottom; and an extrude's height follows the parameter
  that drives it.

- **Scanning advice in plain words.** Under the scan check, the results
  page now says where the scan let the model down and what usually causes
  it, in the app's language.
  - Faces that read noisy, their scatter against the rest of the scan:
    shiny, dark or clear surfaces scatter the scanner's light, and a light
    coat of spray helps. "Set the spray for the next scan" opens the spray
    thickness for the next scan, in Simple mode too, so the coat is taken
    off. A face is judged on its own points, small patch by small patch, so
    a gently curved face cut into flat pieces is not taken for a noisy one.
  - Much of the part with no scan near it, with the sides no scan showed:
    the side a part stands on is never seen, so scan it again turned over
    and drop both scans as one part, scanned in pieces; deep holes need the
    scanner tilted into them.
- **A moulded part's walls drafted as the scan leans them.** The built-in
  route extrudes each profile straight, so a wall drafted 1.5° came out
  upright. Now it reads the scan's walls along X, Y and Z. The part's walls
  that lie on a leaning patch get Banana Scan's draft at the angle the scan
  shows: the walls leaning one way (a cover's outside) at one angle, those
  leaning the other way (its inside) at their own. The neutral plane goes
  where the profile was cut, where the upright walls already meet the scan.
  A wall that can't lean with its neighbours (one split where two slabs
  meet) is left upright and the report counts it. The draft is kept only
  where the part fits the scan at least half a point better. On the bench
  the moulded cover goes from 51 % to 64 % within ±0.1 mm (deviation
  readings from 57.9 % to 72.5 %): nine walls at ±1.5°, fifteen left
  upright. No other bench part changes. The CAD scripts leave the draft out
  and say so; the STEP has it.
- **The CAD scripts are no longer lost on a long feature tree.** Banana Scan
  writes an answer over 40 000 characters to a file and answers with a
  pointer to it. The scripts, the page's model, the hole patterns and the
  draft read the feature list that way and took the pointer for an empty
  tree, so a part with a long tree (the drafted cover) got no scripts. They
  now read the file.
- **A symmetric part is half and its mirror.** The built-in route tries
  cutting the finished part at its middle plane along X, Y and Z and
  mirroring one half back. It keeps the best of these only where the part
  fits the scan as well as it did whole, and the report says which half was
  kept. The two sides are then one design: a change to one is made on both.
  A plane is not tried where the scan does not show both ends of the part
  (the underside it stood on), nor where it runs through the axis of a round
  face (a shaft, a centred bore), since cutting a round face there gains
  nothing. On the bench, the block and the housing are now mirrored at the
  same fit; the plate, the shaft and the others are left whole. The CAD
  scripts build the part whole and name the cut and the mirror they leave
  out; the STEP has them.
- **A hole pattern is one hole and a pattern feature.** A bolt circle, a row
  or a grid of holes is now built as one hole, copied by a pattern feature,
  and cut from the part, not as each hole on its own. The count and the
  spacing are parameters (`n_holes`, `pitch_holes`, and for a grid
  `rows_holes`, `pitch2_holes`), so "6 holes on a Ø46 circle" is one number
  to change. This works for holes drawn in the part's sketch and for holes
  drilled off the scan. It is kept only where the part fits the scan as well
  after. On the bench, the plate's 2 × 2 grid stays at 99.4 % within
  ±0.1 mm and the flange's six holes at 99.5 %. The FreeCAD macro draws the
  copies as circles in the hole's sketch and gives the STEP's solid exactly;
  the Fusion and SOLIDWORKS scripts draw them the same way.
- **Starting the AI model from the built-in part, measured: it stays off.**
  On the bench's eight parts with GPT-6.1 Sol, a model started from the
  built-in route's part fitted no better (never more than 0.2 % better, the
  shaft 1.1 % worse), cost 20 % more and took two thirds longer than one
  started empty: $4.73 and 79 minutes against $3.93 and 47. Limiting it to
  parts the built-in route already fits over 90 % did not help. Settings ›
  "Start the AI model from the built-in route's part" stays, off by default;
  ROADMAP.md (A8) has each part's numbers.
- **E57 and LAS point clouds.** Drop an E57 or a LAS from a long-range or
  survey scanner: it is read as any point cloud is, meshed, and modelled or
  checked. The readers are written into the app, with no dependency.
  - E57 (ASTM E2807): its pages, its XML and its compressed vectors. Every
    scan goes through its pose, points the scanner marked invalid are left
    out, and points may be x/y/z or range/azimuth/elevation.
  - LAS 1.0 to 1.4, every point format, in metres. Feet named by the file's
    coordinate system are turned to metres.
  - A survey's cloud hundreds of kilometres from the origin is moved near it
    first, by whole metres, and the report says so; otherwise it would lose
    its millimetres.
  - Checked: test E57 files are read alike by libE57Format, the reference
    library (through FreeCAD), including their checksums and poses.
  - LAZ (compressed LAS) is not read yet: the app says to save it as LAS,
    PLY or E57 first.
- **A point cloud without normals is modelled.** Most E57 and LAS files,
  and many XYZ files, carry no normals. Until now such a cloud could not be
  closed where the scanner left it open (the end it stood on), and the run
  failed. The normals the app estimates are now turned to face outward,
  agreeing with their neighbours across the cloud, bores facing in toward
  their axis. The close-by-normals step then takes them as it takes a
  file's. The bench shaft, given as points alone, now models: 95 % within
  ±0.1 mm from XYZ, 96.6 % from E57, 98.1 % from LAS; before, all three
  failed.
- **The scan's faces, coloured.** Each run reads the scan's flat faces and
  its round ones: a bore or a boss, with its axis and size. The run looks
  for the round ones itself, from the strips the engine finds. In the 3D
  view, Faces (Engineer, or More tools › Faces of the scan) colours each scan
  point by the face it lies on, with the faces listed beside it. On the
  bench plate: 96 % of the scan's points on a face, the Ø20 bore and the
  Ø6.6 holes named where the drawing has them. The AI model's brief lists
  them too, as checks.
- **Try a change before making it.** Under Features, "Try it first" makes
  the change on the saved part, measures it against the scan, and keeps
  nothing: "Tried: 99.4 % → 99 % of the scan within ±0.1 mm". Then Make it
  or Leave it. On the plate, the thickness set to the drawing's 6 mm read
  99 %, and made, it came out at 99 %. For numbers and features added by
  hand; a change asked of the AI model is made as before.
- **A guide in the app.** Help › Guide covers scanning for a good result,
  what "Good match" means, changing the part, hints, units and calipers,
  the CAD scripts, your own agent, and what stays on this computer, in all
  nine languages. Help › What's new shows this version's changes, and is
  offered once after an update (the changelog now ships with the app).
- **Add to Claude Desktop in one step.** Settings › AI model, "Add to
  Claude Desktop": the app writes itself as a Claude Desktop extension
  (`Scan2CAD-Local.mcpb`) made for this install and opens it, and Claude
  Desktop asks to install it. No config file to edit. In a browser the
  button downloads the file to open there. The extension holds no copy of
  the app: a few lines of Node, run by the Node Claude Desktop ships, start
  this install's own MCP server. Checked: through it the server answers MCP
  and lists its 14 tools, and a `.cmd` launcher under a path with spaces
  starts. Not checked: the install dialog in Claude Desktop itself. The
  config entry stays below the button, for doing it by hand.
- **SOLIDWORKS too.** Each part now comes with `<part>_solidworks.bas`
  beside its FreeCAD macro and Fusion script. Import it into a new macro in
  SOLIDWORKS and run it: a new part is built from the same feature tree, with
  its sketches, extrusions and cuts, revolves, combines, fillets and
  chamfers, and its parameters as global variables. Each step is its own
  Sub: a step SOLIDWORKS refuses is listed when it ends, and the rest are
  built. Holes along a measured axis are left to the STEP, as in Fusion.
  **Not yet run in SOLIDWORKS:** there is no SOLIDWORKS here to try it. The
  macro is written to the calls SOLIDWORKS records, and its shape is checked
  (every block closed, declarations first, CRLF), but the first run in
  SOLIDWORKS is the real test. The Fusion script has not been run in Fusion
  yet either.
- **Holes that repeat are made an exact pattern.** In the built-in route, the
  circles of a kept sketch that repeat (on a bolt circle, in a row, or now in
  a grid) are moved onto the exact pattern their mean describes, all one
  size. This is kept only where the part fits the scan as well after. The
  bench plate's four holes came out as a 2 × 2 grid, 64 × 34 mm, the
  drawing's spacing, at 99.4 % within ±0.1 mm, and its FreeCAD macro builds
  the STEP's solid exactly. The report names grids of holes too. Not yet:
  a pattern kept as one feature with its count as a parameter (the
  engine's sketch patterns place copies rather than keep a count), and
  building half a symmetric part and mirroring it.
- **Check a scan against its CAD part.** Drop a STEP of the part with its
  scan (or pick "Checking against its CAD part"): the scan is prepared as
  for modelling, best-fitted onto the STEP as the CAD kernel reads it, and
  moved into the STEP's own coordinates, so every place in the report is
  where the drawing has it. Nothing is modelled or spent. The deviation
  colours, bands, angles, sections and the inspection PDF measure the scan
  against the CAD part, and the part reads **Pass** (99 % of the scan within
  ±T) or **Fail**, with the places over tolerance numbered. One STEP dropped
  with several scans checks each of them. On the M12 charger against its
  engineer's STEP: fitted to 0.001 mm, 98.2 % within ±0.1 mm, a Fail. The
  same result came back with the scan turned 30° and the STEP moved 200 mm.
- **Scale the scan from calipers.** In Measure, measure a length on the scan
  (two points, or a rim's Ø), type what calipers read on the real part, and
  the next build scales the scan to it before anything is read off it. Across
  X, Y or Z the reading is taken square across, as calipers read it. Several
  readings are averaged, and one that disagrees with the rest is named. The
  report says the scale and where it came from. The bench block scanned 2 %
  long came back ×0.98040, its fit unchanged at 92.5 %.
- **"What is it for?"** beside the drop, remembered: editing in CAD (the
  STEP and the scripts, as before), printing a copy (the 3MF leads, made
  even when switched off in Settings), checking against its CAD part, or
  cutting from sheet. The Save button saves the file the part is for.
- **The outline to cut, for a laser or waterjet** (cutting from sheet):
  `<part>_cut.dxf`, the part's outline and openings on their own layers as
  true lines, arcs and circles, from the section halfway through its
  thinnest way. A part whose outline changes through it is said; a bent
  sheet still needs a flat pattern, which the app does not make yet.

## 0.10.0 — 2026-11-22

- **Banana Scan's licence named where you install.** The licence page of
  the installer (the app's `LICENSE`) now says where the full text of
  Banana Scan's licence, the GNU AGPL v3, is in the installed app and on the
  web. The third-party notices (Help → Third-party notices) say the one thing
  the app does in Banana Scan's page besides its public protocol: it clicks
  Banana Scan's "allow agent data" button once you have agreed in the app's
  setup.
- **Your own AI agent, from the app.** Settings › AI model has a section
  for it: the command that adds Scan2CAD Local to Claude Code and the entry
  for Claude Desktop, worked out for this install and ready to copy. "Model
  it with your own AI agent", under "Details for the next scan", sends a
  dropped scan to your agent instead of the model set up (Settings can tick
  it for every new scan). The scan is prepared and waits at the modelling
  step, with a note on the part saying what to ask your agent;
  `scan2cad_jobs` now lists such jobs while they are still queued or being
  prepared, and `scan2cad_join` takes one up. While it models, the note
  says how many calls it has made and when the last was, and the bar moves
  with them.
- **The built-in route does more.** It reads the chamfers on the edges its
  profiles leave sharp, as it reads rounds (the bench's chamfered block:
  84.7 % → 92.5 % of the scan within ±0.1 mm), and the threads on its round
  faces at the standard size each matches (the bench's bolt: M10). Holes that
  repeat are named in the report ("4 × Ø6.6 on a Ø40 bolt circle"). A part
  beyond its profiles is laid out in surfaces over the whole scan, kept where
  they close into a solid that fits better.
- **The AI model starts better informed.** Its brief now has what the app
  read off the scan itself: the extent between the faces the scanner saw,
  a turned axis, a stacked part's levels, the round holes with their axes,
  sizes and depths, and holes in a pattern. Settings › AI model can also have
  it start from the built-in route's part (off by default) rather than an
  empty tree: on the M12 with GPT-6.1 Sol, the same fit (98.0 % within
  ±0.1 mm against 98.1 %) in 52 turns for $0.70 against 58 for $0.80, but
  six minutes longer, as the built-in route runs first. A part the built-in route made has "Improve with an AI model":
  the model starts from that part and adds what it lacks.
- **Your part in your CAD program, editable.** Each part comes with a
  FreeCAD macro (`<part>_freecad.FCMacro`) and a Fusion script
  (`<part>_fusion.py`) that build it again from its feature tree: sketches,
  extrusions, revolves, booleans, rounds, chamfers and holes, its parameters
  with them. What they cannot build (a thread, a draft …) is named, and the
  STEP holds it. The bench's chamfered block, built by the macro in FreeCAD
  1.1, came out as the STEP's solid exactly.
- **A sheet part is told again.** Banana Scan now reports a scan's wall
  thickness in another form, and the app had stopped reading sheet metal
  from it; a bent 3 mm bracket reads as sheet again, said in the report.
- **Point at the part.** Under Ask for a change, "Point at the part" writes
  where you click into the request ("make the hole at (12.0, 4.5, 3.0) mm
  Ø8"), and the AI model finds what is there.
- **Add a feature by hand** (Engineer, Features): a round, a chamfer or a
  hole, picked on the part, sized, built, measured and exported, no AI
  model needed. Or **Edit in Banana Scan…** (⋯): the part opens in Banana
  Scan's own window, the queue held; Bring the changes back measures and
  exports it as a change.
- **One tool at a time in Simple.** More tools opens the deviation colours,
  axes, hints or the scan's preparation alone, without switching the window
  to Engineer.
- **Your AI agent can use the app as it is**: `scan2cad_build` builds a part
  the app's own way, `scan2cad_change` asks for a change in words,
  `scan2cad_tree` and `scan2cad_set` read and change its numbers,
  `scan2cad_report` reads its report.
- **Command line:** `--preset <name>`, `--route builtin` (no AI model,
  nothing spent) and `--json` (a line of JSON per scan, for scripts).
- **The tray icon looks like the app's** on Windows: it comes at every size
  the notification area asks for at each display scale, as the taskbar's
  does, instead of a 16 or 32 px picture Windows stretched at 125 or 150 %.
- **The inbox's parts copied out** to a folder of your choice as each
  finishes (Settings › Inbox), and **a program of your own run when a part
  finishes** (File › Run a program when a part finishes…, the desktop app
  only), given the part's folder, its job id, how it came out and its name.

## 0.9.0 — 2026-11-21

- **Model a part with your own AI agent (MCP).** Claude Code or Claude
  Desktop on your Claude subscription, Codex or any MCP client can model a
  scan in the app's place, through `scan2cad-mcp`, an MCP server in the
  install folder beside `scan2cad`. `scan2cad_start` sends a scan; the app
  prepares it as for any run and hands the agent the brief its own model
  gets. The agent models with the same tools (`banana`, `banana_batch`,
  `banana_tools`) and calls `finish`; the app checks, reviews and exports the
  part as it does any, and the files are copied beside the scan. The
  agent's thinking runs in its own client, on your account: the app calls
  no AI provider for it and never holds your login. A long call answers
  "still working" and `scan2cad_wait` collects it, for clients that give a
  call a minute. A job waits up to 30 minutes for a call before going on
  without the agent.

- **The queue as a strip over the list.** Shown when something builds,
  waits or the queue is held: Pause (the part under way finishes first),
  Resume, or Start now with a countdown; its menu runs the queue tonight, at
  the last time used or one you pick. Waiting parts show their place (Next,
  #2 in line). The tray pauses and resumes the queue too, and a notification
  says when a timed queue has started.
- **Spend limits for every provider, and a token limit.** A price per
  provider and model where nothing else says it, so the spend limits apply
  to any model; a token limit per run that applies whatever a call costs
  (warned at 80 %, stopped at it). The cost line and Settings say before a
  run when the limits cannot stop it. Switching the inbox on over a folder
  that already holds scans asks first, with the count and the cost.
- **Claude through OpenRouter costs far less**: its requests ask for the
  prompt cache. On 20 turns of a real run, $0.69 without and $0.11 with.
- **The window at every size.** Under 860 px the side is one row, New scan
  and Parts. The 3D view is sized to what the pane leaves, so its tabs stay
  on screen. A part's picture shows while it loads; long names run to up to
  three lines. Closing with the inbox on asks once, tray or quit. Browse…
  for the inbox folder; Back to defaults in Settings; folders dropped whole.
- **Safer on a shared computer.** A request that changes anything must come
  from the app's own page: another local page is refused. Changing a
  provider's address without a new key drops the saved key, and Settings
  asks first; a key from the environment goes to the provider's own address
  alone.
- **Fixed:** a download whose name has letters outside Latin-1 failed; file
  names keep letters of any script and never take a Windows device name.
- **Uninstalling** removes the "Start with Windows" entry and asks once
  whether to remove the downloaded models and the settings with the saved
  keys; never during an update, never the parts in `Documents\Scan2CAD`.
- **Installers** are built from main or a version tag only, each started
  once and made to build the sample part before it ships, with SHA-256
  sums and a list of what each contains (SBOMs) on the release.

## 0.8.1 — 2026-11-18

- **The M12 is one solid again** (a fix). Since 0.7.0 a stacked part's slab
  left out any region under a hundredth of its largest as a speck: the M12's
  connector, 25 mm² under a 2,831 mm² plate, was cut off and exported as a
  second solid. Only slivers under 2 mm² are left out now. A part the built-in
  route makes in more than one solid, or with a hollow sealed inside, is said
  in its warnings.
- **Pockets with leaning walls** (AUDIT Q5). A slab's hole whose walls lean
  in the scan, a chamfered or drafted recess, is cut from its mouth at the
  lean the scan shows (30, 45 or 60° where within 1.5° of one), in place of
  upright walls. The M12's 1 mm recess in its underside, at 45°: the angle
  check finds no pair of faces off ±0.5° (8 before), the scan within ±0.1 mm
  96.3 → 98.0 %, the part's surface within ±0.1 mm of the scan 92.9 → 95.5 %.
- **A swept bar meets the part.** Its root is carried to the part's skin and
  into it, read with a probe along its first straight, and a bar that would
  stand apart from the part, a solid of its own, is not swept.

## 0.8.0 — 2026-11-18

- **Banana Scan moved on** to afbe23a: Auto layout lays out a part whose
  creases leave most of it one region (a channel with rounded edges) from its
  faces, with curves down the middles of its rounds, reads a node's curves in
  the order they run on the scan, lets go of crease curves that close nothing,
  and cuts a cell that wraps round a bend across it. The app's sample bracket
  goes from failing to build to 72 % of it built as a patch network (its
  pull requests 33 to 35). A network whose patches will not sew along a curve
  is built open there and the report says where, instead of the build failing.
- **Bent round bars swept** (AUDIT Q5). A round bar that bends, a pegboard
  hook or a handle, is found in the scan: its round straights, followed with
  the tube trace, and its centreline read from the scan cut through its own
  plane. It is built as one round bar swept along that centreline, in place of
  the stepped slabs that modelled it, and kept only where the part fits the
  scan as well or better. The M12 charger adapter's two hooks: Ø4 mm, two 45°
  bends at R2.1 mm, as the engineer drew them, and the 1.8 mm steps gone. The
  scan within ±0.1 mm 95.0 → 96.3 %, within ±0.25 mm 98.6 → 99.3 %; the
  engineer's corrected part read against ours at its own mesh's points (which
  crowd the hooks) 47.5 → 95.5 % within ±0.1 mm, the worst 1.40 → 0.28 mm.
- **A stacked part's sketches dimensioned, its levels parameters** (AUDIT
  Q5). Each slab picks its regions by a point inside them, so dimensions no
  longer take the slabs apart, and the levels are parameters (`z_level_1`, …)
  that the slabs either side of each follow: move one and they stay touching.
  The lengths a closed loop already sets are left off, so a snapped profile
  takes its dimensions in one edit, not dozens. The M12: 57 sketch dimensions
  and 7 levels; the fridge bracket 125 and 9; the block 17 and 4; the bolt 76
  and 9.
- **Large scanned sections snapped and dimensioned in seconds, not minutes.**
  The edits a sketch gets are capped by its size; faces within ±0.5° not
  tried are counted in the log and the report. The fridge bracket 305 → 281 s,
  the block 113 → 105 s, the bolt 247 → 216 s, at the same fit; the M12
  312 → 326 s with its dimensions and swept hooks added.
- **OpenAI's own API with its newer models** (AUDIT A12). Calls to
  api.openai.com send `max_completion_tokens`, which its reasoning models
  need in place of `max_tokens`, and the Effort setting as
  `reasoning_effort` (now shown in Settings for OpenAI; xhigh and max go as
  high). A model that refuses an effort is asked again without it. OpenRouter
  and the other providers as before. Not yet tried with a real OpenAI key.

## 0.7.0 — 2026-11-18

- **Faces snapped square, parallel or to a standard angle** (AUDIT Q1).
  A face within ±0.5° of the part's axes, of square or parallel to
  another, or of 30, 45 or 60° is held there, as long as the outline stays
  within ±T of the scan; what was snapped, and what was left as fitted and
  why, is in the log and the report. The AI model's part is snapped the same
  way after it finishes, and kept only where it fits the scan as well.
- **Stacked parts modelled level by level** (AUDIT Q5). The built-in route
  reads the heights of a part's flat faces and fits each slab between them
  its own outline, so rounded ends, pegs and steps come out as scanned
  rather than squared off or left out. The M12 charger adapter: 92 → 95 %
  of the scan within ±0.1 mm; against an engineer's corrected copy 92 → 94 %
  within ±0.1 mm and 93 → 96 % within ±0.25 mm. The fridge bracket 76 →
  84 %, a machined block 61 → 85 %. The built-in route takes 1.5 to 4.5
  times as long (the M12 71 → 312 s).
- **Banana Scan moved on** to 0dc13e0: Auto layout closes an open crease
  graph into patches, and patches can meet curvature-continuous (G2) where
  the kernel allows (its pull request 32); Wrap onto a free-form scanned
  region (pull request 30); and the scan reduced before its pinning passes
  (pull request 31).
- **Angles checked** (AUDIT Q2). Each flat face and each axis of the part
  is read against the scan under it, and the faces and axes meant parallel,
  square, at 45° or coaxial are held to the exact angle: ±0.5°, listed per
  feature in the report and the inspection PDF. A face or a pair further off
  keeps the part from "met".
- **±0.1 mm by default** (AUDIT Q3). The tolerance is the ideal ±0.1 mm,
  wider only where the scan's own scatter needs it, and said. A printed
  part's thin walls are no longer taken for sheet metal. The report gives the
  share within ±0.25 mm, the tolerable band, beside it.
- **A refused API key stops the run** (AUDIT Q4), with what to do: set a new
  key in Settings → AI model, then pick up where it stopped. The built-in
  route no longer builds the part in the model's place without a word. With
  no key set at all, the run stops before it starts. The second-opinion
  model's missing or refused key is said in the log and the report.

- **Runs about as quick as before 0.6.0, the fit gain kept** (AUDIT O2).
  The scan is reduced to a third of the tolerance, not a quarter: half the
  triangles to model on the gear and the product part, with the fit within
  ±T and its rms about the same. A scan that needs more triangles than the
  limit is reduced to the limit at once, not after pinning passes it throws
  away: the 6.1 million triangle bracket's reduction 306 → 60 s, the
  compressor's 77 → 20 s, the same mesh.
- **Banana Scan moved on** to 3e2062a: the early cap above (its pull
  request 31), and Wrap onto a free-form region of the scan, its stretch
  read and warned of (pull request 30).

## 0.6.0 — 2026-11-18

- **Banana Scan moved on** to 1aaf5bb: a patch network laid out by itself
  over a free-form region (Auto layout, `reverse.network.auto`, its pull
  request 27), and Wrap, a sketch embossed or debossed onto a measured
  cylinder, cone or plane, with planes along a path (pull request 28).
- **Updates in the app** (AUDIT F1, L8). The app checks a release feed at start and
  once a day, and Settings → Updates can turn that off.
  - When a newer version is out, it downloads it in the background and says
    "Version X is ready" with its changelog section.
  - It installs on restart or quit, never while a scan runs or waits in the queue:
    NSIS on Windows, the AppImage swapped in place. The .deb gets a notice with a
    link.
  - Every update is checked first. The manifest must be signed with the
    publisher's Ed25519 key (a spare key is built in, for a leak), and each
    installer must match its signed size and SHA-512. Anything else is refused,
    deleted and said plainly.
  - It stays off ("not set up") until the publisher makes the keys
    (`scripts/make-update-key.mjs`). `scripts/update-manifest.mjs` and the
    installers workflow build and sign the feed. See `docs/updates.md`.
- **What a part costs, before it runs** (AUDIT F3). A line under the drop
  says about what a part costs with the AI model set up — from what it
  cost on past parts here, else its price times a typical part — and this
  month's spend. Settings → AI model → Monthly limit: once the month
  reaches it, no new run with a paid model starts until next month, the
  part says why, and a run may spend only what the month has left.
- **Presets for parts** (AUDIT F4). "Details for the next scan" has
  Material and Process, and presets: details saved under a name and picked
  for the next part. Scans saved into a subfolder of the inbox named after
  a preset get its details, and a `part.json` beside `part.stl` gives a
  scan its own.
- **Build again with another model, and compare** (AUDIT F5). The part's ⋯
  menu builds it again beside the first with another model, or the
  built-in route, and shows two runs side by side: their fit, deviation,
  cost and time, the better marked.
- **Export choices** (AUDIT F14). Settings → Pipeline names the STEP, STL
  and 3MF by a pattern ({name}, {date}, {id}, {preset}), and can add an
  STL in inches. The STEP stays millimetres, AP214: the engine offers no
  choice yet, though a STEP file names its unit and CAD in inches opens it
  at its true size.
- **What the built-in route is for** (AUDIT O10). Setup and a part the
  built-in route could not model say it suits extruded and turned parts,
  and that teeth, ribs and cast or moulded shapes need an AI model; such a
  part offers to build it again with one.
- **What was sent to the AI model** (AUDIT F9). A part's ⋯ menu shows
  everything its runs sent to the model's provider, in order and with
  sizes: the app's instructions, the part's details, each tool answer,
  each picture (and those kept back), the app's own notes, and what went
  to a second-opinion model, with the model's answers marked as received;
  the record itself can be downloaded. A new setting, also per scan,
  keeps file names out of what the model reads: the part is "part", its
  scans "part.stl", its folder "<job>". The viewer says when it was on.
- **Reports under your company's name** (AUDIT F13). Settings → Report
  takes your company's name and logo (PNG, JPEG or WebP, up to 512 KB);
  the inspection PDF and the written report carry them at their head.

- **A part's files drag out of the window, and its STEP opens in your CAD
  program** (AUDIT U14). In the desktop app, drag Save STEP or any line of
  More files into FreeCAD, Fusion, SolidWorks, a folder or an e-mail: the
  file itself goes. More files also offers "Open the STEP in FreeCAD",
  "Fusion" or "SolidWorks" for each one installed, as it offers the slicers.
- **Diagnostics from the page and the Help menu** (AUDIT U15). A part's ⋯
  menu saves its diagnostics bundle, with or without the pictures the AI
  model looked at; Help (the ? beside Settings) and the desktop app's
  Help → Save diagnostics… save the app's. Nothing is sent: the zip is
  yours to pass on.
- **Settings → Storage** (AUDIT F12): the parts and the local AI models by
  size, the trash and the free space, and the clean-up rules for old parts'
  working files, with "Clean up now…", which says what would go and asks
  first. `GET /api/storage` gives the sizes.
- **More files: a long file type no longer runs into its name** (AUDIT
  U16): the engine's project file says "Project", and the type column
  keeps its width.
- **A running part on the taskbar** (AUDIT U2). In the desktop app the
  taskbar button shows the running scan's progress, in yellow while it
  pauses or while a scan waits for you to check its axes.
- **The pictures the model saw, in the activity** (AUDIT U13). Each
  picture the AI model looked at during its run is shown small in its
  line of the activity log; a click opens it full size, and the log can
  show the pictures alone.
- **A page left open when the app restarts says so** (AUDIT R11). In a
  browser, a page from the app's previous start now says once "The app
  restarted: open its new address", instead of an error for every click.

- **The queue can be held, reordered and set for the night** (AUDIT F7).
  Queued jobs move up and down; the queue can be paused (the job under
  way runs on, nothing new starts) and released, or held until a time:
  `scan2cad queue at 22:00` runs the day's scans overnight. The order and
  the hold outlast a restart: jobs waiting in the queue when the app
  closed wait again, where they were, instead of failing.
- **Pause a run and pick it up later** (AUDIT F2). Pause stops a running
  job at its next safe point — the end of the AI model's turn, or before
  modelling begins — with its checkpoint saved there, and the queue goes
  on; Resume carries on from the checkpoint. On the page, from
  `scan2cad pause` and `scan2cad resume`, and the service's API.
- **Old parts' working files can be cleaned up** (AUDIT R5). New
  clean-up rules, off by default: of each part that ended more than 30
  days ago, its transcripts, the model's pictures and its checkpoints go
  to the trash (kept a week); its deviation readings and input scans
  too, on asking. The STEP and every other output stay. Daily when
  switched on in the settings (`cleanup`), or now with `scan2cad cleanup`
  (`--dry-run` to see first), which works with the app closed too.
- **A full disk no longer stalls the queue** (AUDIT R10): a job whose
  record cannot be saved is failed, saying why, and the next one starts.
- **The app stays responsive while the built-in route models a part** (AUDIT
  O11). The service's own readings of the scan — the holes it drills, the
  doubled-skin check, the sections' deviations and the face sample at
  verify, the turned axis and the profile's angle — ran on the thread that
  answers the window (the app's main process), and held it for one to two
  seconds at a time on a small bracket, longer on a large scan. They run in
  a worker now, on the same code: the bracket's slowest answer while
  modelling went from 2.3 s to 3 ms, with the same part and figures.
- **A test that failed under load no longer can** (AUDIT R16): the engine
  status test moves its own clock instead of timing answers.

- **A fallback model** (AUDIT F6). Settings → AI model → Fallback model
  (engineer view) takes a second provider and model. When the first fails
  for good, its retries spent — down, rate-limited past its wait,
  unreachable, its key or its model refused, or declining to answer — the
  fallback carries on from where the run stood, for the rest of the run.
  The job's log and the report say which model took over, at which turn
  and why, and the report gives what each model spent. A model on this
  computer is never followed by one in the cloud unless a box of its own
  allows it, since the part would then leave the computer: not allowed,
  the log says the fallback was not used.
- **Uploads** (AUDIT A17). The 4 GB limit is counted as the bytes arrive,
  so an upload sent in chunks, which gives no length, is refused at the
  limit too. An upload is written under a temporary name and moved into
  the job only when whole: one that breaks off or is refused leaves
  nothing, and a scan already there stays as it was. A bad %-escape in a
  file name, or a body that is not JSON, is answered 400, not 500.

- **A model download that slows to a crawl picks itself up.** One
  connection to Hugging Face's servers can get stuck at a trickle while a
  new one runs at full speed: measured here, 1.5 MB/s against 80, which
  would have made the 59 GB gpt-oss 120B an 11-hour download. A connection
  that falls below 15 % of the best the download has had, stops, or
  drops is now left for a new one, which goes on from where the file is.
  A line that is simply slow is never cut off: each download is measured
  against itself. A download that keeps stopping gives up after six tries,
  keeping what came, to be resumed.

- **The scan is reduced to a quarter of the tolerance, and before it is
  aligned** (AUDIT O2, O4). The warning "Repairs doubled the scan's noise"
  came from the noise reading, not the scan: on a reduced mesh it reads the
  surface's curve as scatter, and it is no longer taken. The reduction was
  held to a four-thousandth of the part's size, up to twice the tolerance
  the part is scored at on a large part; it now holds a quarter of it, and
  the preparation says what it moved (99.9 % of the scan within, rms), with
  a warning only past half the tolerance — when the triangle limit is too
  low to hold it, with what to change. The alignment runs on the reduced
  mesh: 2–6 s, from 10–76 s. A scan over 3 million triangles is said as it
  opens. Measured on four scans: within ±T up on three, rms down on three;
  the runs take longer, the model being read from more triangles.
- **Banana Scan moved on** to 2c0ad64: `scan_qa` and `mesh_inspect` run as
  long reads (its pull request 26), so a scan of 1.5 million triangles or
  more is no longer refused at the 40 s answer limit.

## 0.5.0 — 2026-11-17

- **Banana Scan moved on** to 2417fe1: unroll and flatten (its pull
  request 25), flat patterns of a scanned surface as DXF and SVG — a
  cylinder or cone unrolled by the element fitted to it, a bent sheet
  flattened with how far it had to stretch reported — and `mesh.unroll`,
  `mesh.flatten` and `mesh.export_pattern` for an agent. It brings three.js
  0.187 with it (Banana Scan's pull request 19).
- **Point clouds: files of any size, binary PCD, and the app answers while
  one is meshed** (AUDIT R6, R13, O6, O8, O9). A point cloud is read 16 MB
  at a time: a 2.3 GB binary PLY, which failed, reads in under a second,
  and a text cloud past 512 MB, which failed too, reads. A text cloud takes
  a quarter of the memory it did (3 million points: 848 → 217 MB) and about
  half the time. PCD files are read by their header, binary and compressed
  ones too; a binary PCD used to fail as "only N points". Reading, thinning
  and normals, closing a cloud by its normals, and the STL check run in a
  worker thread, so the window and its requests no longer wait for them
  (400,000 points held them 14 s). A job keeps no copy of the triangles made
  for the engine, twice the cloud's size, once they are wrapped; and a run
  again meshes the cloud again instead of opening those triangles as the scan.

- **Marker dots are no longer found on scans that have none, and come
  off a large scan in one pass** (AUDIT O3). Bumps on a cast or scanned
  surface were taken for dots and cut out: 1 on the Artec gear, 4 on the
  compressor, 16 on the suspension bracket. A dot must now have a
  sticker's shape: a flat top, a sharp rim 3 or 6 mm across, flat
  surface round it on every side; and a scan must have at least three of
  a size, as stickers come in numbers. Those three scans now lose
  nothing, and real dots are still found. Every dot is cut in one edit
  and filled in one more, not two edits a dot: 16 places on the 6.1
  million-triangle bracket took 437 s, now 38 s. The search itself is
  about three times faster (125 → 39 s there).

- **A tray icon: the app keeps working with its window closed** (AUDIT
  F11). While a scan runs or waits, or the inbox is on, closing the
  window hides it to the tray (said once, the first time). The tray's
  menu opens the window, shows the scan building and its stage, opens
  the inbox folder and quits, asking first while scans run. "Start with
  Windows, in the tray" starts the app at sign-in with no window, so
  scans dropped in the inbox are processed unattended; it is off until
  you tick it. On Linux the tray shows where the desktop has one.

- **The app's log no longer grows forever** (AUDIT R5, the log half).
  `scan2cad.log` rotates at 5 MB, keeping three older files beside it.

- **A diagnostics bundle for support, with no key or token in it**
  (AUDIT F8, L12). One zip holds a job's record, log, agent transcript
  and pictures (or leave the pictures out), the app's logs, the
  versions, the hardware and the settings, so a client can send a
  failing job safely. API keys, encrypted keys, the app's tokens and
  anything shaped like a provider's key, a `Bearer` or `Authorization`
  header or `x-scan2cad-token` are scrubbed from every file in it, the
  logs and the transcript too; `MANIFEST.json` lists the files and
  counts what was scrubbed, never the values. The part's own files are
  listed, not included. From `GET /api/jobs/<id>/diagnostics`,
  `GET /api/diagnostics`, or `scan2cad diagnostics [<job>]`, which works
  from the app's files when the app is not running.

- **A model whose context fills up no longer ends the run** (AUDIT R7,
  R14). When the provider says the request is too long (OpenAI, OpenRouter,
  Anthropic, Gemini, Mistral, LM Studio and the built-in llama.cpp runner
  each word it differently), the model writes itself a handover from a
  shortened history (old answers and pictures dropped) and carries on in
  a fresh context; when not even that fits, the app writes the handover
  from what the run did. From then on it hands over sooner and cuts long
  answers shorter. One turn's answers together are capped too, the tool
  list included, each long one saved whole for the model to read on. Only
  a context too small for the part when fresh still ends the run, saying
  so. Two pictures taken in the same millisecond are no longer saved over
  each other.

- **The engine finds a free port, a cancel is quick, and the command
  line no longer hangs or leaves the app running** (AUDIT R3, R8, A16).
  When another program holds the engine's port (7417), the engine takes
  a free one, as the service does, and its page pairs there. Cancel
  answers at once instead of waiting up to 40 s for the engine's call,
  and stops the build the engine was running, so it is idle for the
  next scan. `scan2cad` stops waiting on a scan the app's restart cut
  short, closes an app it started when you press Ctrl+C, and sends
  scans as they are read, so files above 2 GB go too.

- **Watching for security problems** (AUDIT S14, R15, S15). Every Monday
  `npm audit` checks the service's, the desktop shell's and the engine's
  dependencies, and fails on a high-severity issue in anything that ships;
  Dependabot proposes updates into `dev`. `SECURITY.md` says how to report
  a problem. The tests now also run with the engine built, starting it and
  pairing its page in a headless browser, and the desktop shell's link and
  IPC guards are tested, and a lint step (ESLint) runs on every push. The
  README explains the shell's two GPU switches and what they cost.

- **The built-in route no longer spends minutes on parts it cannot
  model.** It ranks its profiles and their combinations on a comparison
  with the scan that takes under a second, leaving the full review (a
  minute or two on a large scan) to the finished part, and stops after its
  single profiles when the best fits under 20 % of the scan, saying the
  part needs an AI model. The gear: modelled in 35 s, not 334 s; the
  compressor in 4 s, not 374 s; the bench's parts in about a minute each
  (up to 6½ before), every size still found.

- **Closing the app mid-run asks first.** Closing the window or choosing
  Quit while a scan runs or waits in the queue offers to keep running in
  the background: the window closes, the queue is finished with a
  notification for each result, and the app then quits. Starting the app
  again brings the window back.

- **The computer stays awake while scans run**, so an overnight batch is
  no longer stopped by Windows going to sleep. It may sleep again once the
  queue is idle.

- **A crashed window reloads itself**, and one that stops responding
  offers to reload. The scans carry on either way.

- **Reload and the developer tools are no longer in an installed app's
  menu.** Start it with `--devtools`, or with `SCANLOCAL_DEVTOOLS=1`, to
  have them.

- **PTX point clouds** from long-range laser scanners (Leica, FARO, Trimble):
  every scan in the file is taken through its own transform, the points the
  beam got nothing back for are left out, and it is read in metres whatever
  units the job says. It then goes the way of any point cloud. Banana Scan
  opens PTX itself as well, as a surface made from each scan's grid.
  A point cloud in metres was wrapped without the check that the wrap
  covers all of it (its size was compared in metres with the wrap's in
  millimetres): now compared in millimetres.
- **Banana Scan moved on** to 0de72bd: curvature shading, the scan
  coloured by how it bends (convex, flat, concave) with a legend in radius
  and a control for the neighbourhood, and `scan.curvature` for an agent
  (its pull request 24).
- **Banana Scan moved on** to b32977a: PTX scans open as the scan, each
  scan's grid made a surface as it is read (its pull request 23).
- **Local models** (AUDIT A10, S10, S11, R2, R4, R12). A download that
  finished but was not renamed now finishes: the file is checked and kept,
  where before it failed on every try. Downloads come from a fixed revision
  of each Hugging Face repository, so a file changed there later is not
  downloaded only to fail its check. A download, or a run, that would not
  fit on the disk is refused at once, saying how much room it needs. The
  built-in runner answers only this app: it is started with a key made at
  each launch. A model sitting unused for 10 minutes with no job running is
  unloaded, giving its GPU memory back; the model list has "Unload" for
  doing it now; and a runner left behind by an app that was killed is
  stopped at the next start. A large model on a slow disk gets longer to
  load: about 27 minutes for the 63 GB gpt-oss 120B, not 5.
- **The jobs list, uploads, delete and the first minute** (AUDIT U2–U4,
  U7, U9–U14). The list searches, filters by how each part went, sorts,
  shows each part's picture, renames a part (⋯ menu or a double click on
  its name) and deletes several at once. Delete is no longer for good: a
  job waits a week in the trash (`jobs/.trash`), with Undo. An upload shows
  its progress, and one that breaks off leaves nothing behind. A scan
  dropped before the engine was started goes in once it is, and "Try it
  with a sample part" builds a made-up machined plate. A run shows the AI
  model's spend of its limit live. More files offers every file in one
  zip; the 3D view saves a picture, switches its background, and starts
  again after the graphics driver resets; the activity filters by kind
  and copies. The header pills open their settings, and the drop area
  names every format it takes.
- **Security** (AUDIT S5–S9, S12, A18): the desktop app answers its own page
  only, refuses pages a camera, microphone or location, and embeds no other
  page; the settings file and its folder are readable by you alone (Linux,
  macOS); the service run on its own drives its browser over a pipe, with no
  debug port open to other programs, and starts only a file named as a
  browser; the engine is given no API key from the environment; a key is
  never sent unencrypted to another computer, and Settings says when a key
  goes somewhere other than its provider's own address; settings are checked
  when saved and when read, and an inbox folder that cannot be opened no
  longer stops the app from starting.
- **The finished STL is checked 5 to 7 times faster, on a third to half the
  memory** (AUDIT O5): the same answers to the last digit, 13 s down to 2 s on
  a scan of 3.4 million triangles.
- **The window's status no longer waits for a busy engine** (AUDIT O7): it
  answers from the engine's last known status and asks again in the
  background, so the page stays quick while a large scan is being repaired.
- **The built-in route drills the holes it used to miss.** Its profiles
  are read through the middle of the part, so a hole off them was lost;
  the round holes are now read off the scan itself, in any direction (a
  shaft's cross hole at an angle too), and drilled as deep as the scan
  shows them, kept only where the part fits the scan no worse. On the
  bench, with no AI model, every size of the bracket (7), the shaft (6),
  the flange (8) and the plate (8) is now within tolerance (was 23 of 29).

- **A simpler window, with every tool one switch away.** Simple, the new
  default, shows the part in a 3D view that fills the window, one sentence
  on how well it matches the scan ("Good match", "Close", "Needs a look"),
  Save STEP with the other files in a menu that says what each is for, and
  "Ask for a change". Engineer, a switch in the header, adds the axes,
  hints, prepare and deviation tools, the feature tree, sections, the
  report, the activity and the advanced settings. The jobs keep their own
  scrolling list; a run shows its steps ticked off with their times and
  the scan as soon as it is aligned; a failure says what happened and what
  to try, the raw message under Details; the first start shows the setup
  alone, and the setup opens in the window and starts on a model already
  on the computer when one does a part in time. Settings apply on Save
  and ask before dropping changes; the app's own dialogs replace the
  system's. The design audit behind it is `DESIGN_AUDIT.md`.
- **The window keeps answering through a long run.** The engine's status
  the window asks for every 10 s no longer waits behind a long engine
  call (hole filling on a large scan): after 1.5 s the last status known
  is given. The marker-dot search runs on a thread of its own (4.6 s on
  the 144,000-point bracket), and the repair step says when it starts
  filling holes.
- **The built-in route closes open sections and revolves turned parts.**
  A section across a side the scanner did not see is closed along the
  scan (bridged across a bore's unscanned middle, on the side the scan's
  normals put the part), and a turned part is half its profile revolved
  about the axis its sides turn round, clear of bolt holes and cross
  holes. On the bench, with no AI model: the bracket 4 of 7 sizes (was 2),
  the shaft 5 of 6 (was 2), the flange 6 of 8 (was 2); the plate still 8
  of 8. (Its holes off the middle sections: the entry above.)
- **A part scanned in pieces:** its top and its underside, say, dropped
  together with "These scans are one part, scanned in pieces" ticked (or
  `scan2cad --pieces`), become one job: each piece placed on the largest
  where the two share surface and merged into it before anything is
  measured, through Banana Scan's new Merge scans. A piece that cannot be
  placed is left out and said so in the scan check.
- **Banana Scan moved on** to 61de009: Merge scans (its pull request 21),
  and its build and tests working again with three-mesh-bvh 0.9 and
  occt-wasm 5.17 (pull request 22).
- **Ten languages:** German, French, Spanish, Italian, Portuguese
  (Brazil), Polish, Japanese, Simplified Chinese and Korean beside
  English, chosen in Settings or this computer's. The page, the setup, the
  tray menu and notifications, the inspection PDF and the AI model's notes
  follow it; the activity log and the Markdown report stay English.
  Translated by Claude, not yet reviewed by native speakers.
- **The 3D view's mouse and keys in Settings:** a new 3D view tab picks
  Fusion, SolidWorks, FreeCAD or Scan2CAD and lists that style's keys. The
  choice is kept in the settings, so it survives a restart, and Fusion is
  the default for anyone who hasn't chosen. Each style's keys are that
  program's own: SolidWorks' Ctrl + 1–7, F, Z and the arrows (Alt rolls);
  FreeCAD's 0–6, V then F, Home, Page Up / Down and Shift + arrows to roll;
  Fusion's F6 to fit, with 0–6 for the standard views as Fusion has no keys
  for them. A style picked in the old dropdown in the view is carried over.

## 0.4.0 — 2026-11-17

- **An audit for clients** (`AUDIT.md`): bugs, security, licensing, the UI,
  features and speed measured on real scans, each with its file and line;
  its P1 fixes are in this version.
- **Files kept safe:** a damaged settings file is moved aside, keys and
  all, and the page says where; job, result, checkpoint and settings files
  are written whole, so a crash never leaves half of one; a local model is
  removed only from its own folder.
- **Security:** the AI model's tool guard checks every call in a batch and
  every file path at any depth of its arguments; a link stays in the app
  only on the app's own address; every page carries a Content-Security-Policy
  and a job's reports are served sandboxed; the installed app ignores
  `NODE_OPTIONS` and `--inspect` and encrypts its cookies (Electron's fuses).
- **The spend limit applies with Anthropic:** its calls are priced from its
  list prices; a model on this computer counts as $0, with no warning.
- **A model call that stalls** is given up after 15 minutes (an hour on this
  computer) and tried again, waiting as long as the provider asks.
- **Jobs:** Delete is refused on a running job, with the reason, rather than
  cancelling it; Run again and Cancel ask first; a cancelled run keeps its
  checkpoint and can be picked up where it stopped.
- **The inbox** takes a `.txt` only when it holds points, keeps an earlier
  file of the same name in `processed/`, and stops retrying a copy that
  failed.
- **Ollama:** two sizes of one model no longer share a context variant.
- **Mouse styles and view keys** in the 3D view: Scan2CAD (the default,
  now middle-drag turns, right-drag pans), Fusion, SolidWorks or FreeCAD,
  remembered; keys 0–6 for the standard views, F to fit.
- **Each style as its program's defaults:** Fusion zooms with Ctrl + Shift +
  middle and fits on a double-click of the wheel; SolidWorks zooms with
  Shift + middle, rolls the wheel the other way, fits on a double-click of
  the wheel and has its keys (Ctrl + 1–7, Z / Shift + Z, the arrows);
  FreeCAD pans with the middle and turns with middle + left (or right) held
  together, no longer left-drag. Fusion, SolidWorks and FreeCAD zoom at the
  pointer. A middle click no longer starts the browser's autoscroll over
  the view, and only the left button picks a point.
- **RAM speed on Linux and macOS:** read from the modules (dmidecode, an
  Intel Mac's system_profiler), from Apple silicon's chip, or measured in
  about a second where nothing says — no longer assumed. On WSL the
  measurement put modules rated 57.6 GB/s at 59.7.
- **Sections with a DXF:** the part cut across X, Y and Z at three levels,
  its exact outline over the scan, each scan point coloured by its
  distance; on the results page with a DXF of each for CAD, and the three
  through the middle in the inspection report.
- **Large mixture-of-experts models on GPU and RAM:** too large for the
  GPU, every layer stays there and just enough layers' experts go to RAM
  (`--n-cpu-moe`), the experts' size read from the model file. Measured on a
  16 GB GPU with 64 GB of DDR4: Qwen3 30B A3B writes 24.3 tokens a second,
  against 16.8 with whole layers spilled. The speed estimates for work
  shared by GPU and CPU now follow those measurements; gpt-oss 120B is
  planned at about 10.5 tokens a second there, 29 minutes a part.
- **Pick up after a crash:** a run keeps a checkpoint as it models (the
  prepared scan, then the AI model's work every 4 turns); cut short by the
  app stopping, it reads **cut short** on the next start and is picked up
  from there, the model told so and its earlier turns and spend counted. A
  change cut short is kept in its words, to make again.
- **Keep the scanner's coordinates:** the STEP, STL and 3MF where the part
  sat in the scan, so parts of an assembly scanned together line up — per
  scan, as a default in Settings, or `scan2cad --scanner-coordinates`. The
  part is moved there for the exports alone.

## 0.3.0 — 2026-11-16

- **Open with, and a command line:** the installer adds Scan2CAD Local to
  "Open with" for scans (never their default), and a scan opened that way
  starts as a job at once. `scan2cad <scans> --out <folder>` runs a batch
  through the app as it is set up, starting it without a window when it is
  not running.
- **Inspection report as a PDF** beside every part: the verdict and its
  numbers, the colour map with each place over tolerance numbered and
  listed, the sizes against standards, what was measured or inferred, the
  scan's warnings and the part pictured. Printed by the app's own window,
  or Chrome for the service alone.
- **A thread no longer reads as a doubled skin:** the scan check took a
  thread's flanks, a pitch apart, for two scan passes; a twin with any
  surface between it and the first layer is no longer counted.
- **Harder bench parts:** a moulded cover (draft, rounds, a freeform dome,
  thin ribs), an M10 hex bolt and a chamfered, counterbored block scanned
  twice down one side. GPT-6.1 Sol 26 of 26 sizes on them, the built-in
  route 13. The bench scores the part as drawn (no print clearance),
  retries a request the app drops, and can score a job already run.
- **The built-in route keeps holes:** it sketched only a section's outline,
  so holes and bores were filled in, and extruded the scan's whole span,
  its noise included. Now every chain is sketched and only the solid
  regions extruded, between the end faces the scanner saw: the bench's
  plate 8 of 8 sizes (it was 2).
- **A point cloud with a side never scanned** (the end a part stood on) is
  closed by its normals when the wrap cannot settle, across that side, and
  the area drawn where there were no points is reported as inferred.
  Before, it failed: the wrap's ball got in through the opening.
- **A part re-aligned by the AI model while it models it:** the run's axes
  and the scan's points in the 3D view follow it. Before, the points stood
  where the part had been, and hints and the prepare box were placed by
  the old axes.
- **Reference bench** (`server/bench`): five parts of known shape made into
  MetroY-like scans — noise, marker dots, unseen faces, a broken end, a
  point cloud — run through the app, each model scored on its true sizes,
  on the true surface and its volume; real scans join with sizes measured
  by calipers, and runs compare side by side.
- **A bore's open end is no longer capped:** where the face a through hole
  ends in was not scanned (the underside a part stood on), filling small
  holes domed the bore over and up out of its top face — 1 mm proud on the
  bench's plate. Such a rim is now told by the bore's wall round it and
  left open, and the report says how many.
- **A CAD export densified before modelling:** an STL from CAD, with its
  points only on its edges, is cut into triangles no longer than the scan
  check suggests (1 mm) before anything is measured, kept under the triangle
  limit. Its sections now close, so the profiles from every side can be
  combined: the M12 charger adapter went from a filled-in slab (58.7 %
  within ±0.2 mm, 77 % too much material) to the plate's outline (85.2 %).
- **Scan check warnings** before modelling: a doubled skin (two passes not
  aligned), faces out of parallel, a bowed face; shown at the top of the
  job and in the report. The cost on the results page has its dollar sign
  back, and a job waiting for its axes no longer shows an empty route.
- **Prepare the scan:** keep only what lies inside a box, smooth the scatter,
  fill holes up to a size, set in the 3D view and shown by running to the
  axes check again. A job waiting for its axes now always shows the scan's
  points, whatever the last part left the switch at.
- **Measure in the 3D view:** distance, angle, and radius and Ø from three
  points on a rim, on the part or the scan. The hints and measurements are
  listed under the view, so it stays put while you click.
- **Standard sizes count only holes and pegs:** a face counts by how far round
  it goes, read from its rims, so the rounded corners of an extruded profile
  are no longer listed (a threaded screw on the built-in route: 70 rows to
  none; the CP33 buffer: 13 to its 3 real holes).
- **Spend limit per run:** $5 by default (Settings → AI model). The model is
  told to wrap up at 80 % of it and stopped at it; the part is left as it
  stood, the built-in route making one when the model had not. Where the
  provider does not report costs, the run says the limit could not apply.
- **Standard sizes in the report:** every hole and peg beside the nearest
  standard size (ISO and ANSI clearance holes and tap drills, socket-head
  counterbores, bearings, thread diameters), as built and as the scan has
  it, snapped or not and why; a snap further from the scan than ±T says
  "check it".
- **Ready to print:** a 3MF beside the STL; threads in both 0.15 mm looser
  to print (the STEP keeps them nominal; Settings → Pipeline); and **Open in
  OrcaSlicer / Bambu Studio / PrusaSlicer / Cura** for those installed.
- **Broken parts:** rebuild a broken part whole, or make only the missing
  piece with a fit clearance, to print. The AI model mirrors the surviving
  side where the part is symmetric. The piece is the STEP and STL, the whole
  part beside it; the 3D view shows the piece in orange on the whole part.
  On a buffer with a quarter cut away: the whole part rebuilt within 0.13 %
  of the original's volume, the piece 4.80 mm deep for 5.00 mm missing less
  0.2 mm clearance.
- **Pictures without the model's helpers:** the report's pictures leave out
  the fitted elements and sections the model worked with.
- **Where each face comes from:** each face of the part measured, partial or
  inferred from the scan, summed by feature: a tag on each feature in the
  Features list, and a table in the report with what was omitted from the
  scan.
- **What the model assumed**, on the results page: the regions it inferred,
  numbered in the 3D view where it said they are, with **Inferred** shading
  the part amber where no scan is near; its choices that could go the other
  way, each switched with one click (the AI model rebuilds it, and back); its
  other decisions. The report lists the choices and which were switched.
- **Changing a finished part waits for the engine:** a change sent while the
  app is starting no longer loads the engine page twice (the second load
  aborted the first), and the change waits for the part to be built after
  opening it and after each edit (at most 5 min), saying plainly if no
  closed solid comes of it.

## 0.2.0 — 2026-11-16

### Modelling
- **Ask for a change in words** after a run ("make the arm 10 mm longer",
  "add a Ø4 hole in the back wall"): the AI model edits the finished part,
  checks it and exports it again. A change it cannot make leaves the part as
  it was, saying why.
- **A changed part reads "changed"**, by hand or in words: the changes
  outrank the scan, and the report gives the scan check beside them. **Back
  to the part as built** returns to the build and its own verdict.
- **Hints on the scan:** click the 3D view to mark a feature in words ("a Ø8
  bore, through"), an area to ignore (putty, a clamp: cut out first), or a
  plane the part is mirror-symmetric about. The AI model takes them as facts;
  they stay put in other axes or units.
- **The built-in route (no AI model) is editable:** its profiles are
  dimensioned as measured, and its extrudes' lengths and rounds' radii are
  parameters (`len_x`, `r_round`…). A round the kernel will not build is
  left off, not left failed in the tree.

### Scans in
- **Marker dots** are removed before measuring: Revopoint's 6 mm dots and the
  3 mm aftermarket ones, cut out and filled to the surface round them.
- **Scanning spray:** give the coat's thickness and the scan is shrunk by it.
- **Units:** chosen, read from the file's header, or millimetres; a part so
  small it may be in inches says so, with **Run again in inches**.
- **Check the axes before modelling:** the job waits after alignment with the
  scan in the 3D view, to turn its axes or place hints; **Run again with
  these axes** rebuilds a finished part in another pose.

### The app
- **API keys in the system's secure store** (Windows DPAPI, the macOS
  Keychain, the Linux keyring), never in plain text where there is one; keys
  saved before are moved over. Settings says where each key is kept.
- **The local service needs a token** made at each launch, so other programs
  and users on the computer cannot drive it.
- **The setup takes a cloud provider's key and model**, checks the key with
  the provider before keeping it, and suggests the frontier models first
  (batch endpoints left out).
- **Notifications** when a job finishes, fails, waits for its axes, or a
  change is made, while the window is not in front.
- **The part's model spend** adds up over its run and its changes.
- **A new run clears what the last one made**, so a run that fails partway
  never shows the previous run's files as its own.

### Engine
- Banana Scan at 40fe474: its pictures frame a part grown past its scan (the
  report's views no longer cut off a lengthened part).

### Fixes and checks
- The AI's file writes are held inside the job folder (a sibling folder whose
  name starts with the job's was let through).
- Tests run on every push, on Windows and Linux.
- Tested with a real model (GPT-6.1 Sol through OpenRouter): a fridge
  bracket modelled to 85.4 % within ±0.2 mm for $0.72, a Fusion-made TPU
  buffer rebuilt to 99.9 % within ±0.1 mm (its volume within 0.004 %) for
  $0.65, and two changes in words made as asked.

## 0.1.0 — 2026-11-16

The first build: drop in a Revopoint MetroY scan (STL, PLY, OBJ, 3MF, or a
point cloud) and get a STEP, a printable STL, the Banana Scan project and a
report. The AI model of your choice, a cloud provider or one running on this
computer (GPU, CPU or auto), models the whole part; a built-in route models
prismatic and sheet parts without one. The live deviation colour map, the
editable feature tree, and the AI model set up during installation.
