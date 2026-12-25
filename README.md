<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Scan2CAD Local

Drag a 3D scan in, get a STEP part out, on your own computer.

Built for Revopoint MetroY exports from Revo Scan. Any STL, PLY, OBJ or 3MF
scan works. Each scan is checked, repaired, aligned and rebuilt as a solid
with designer-like geometry: planes, extrusions, cylinders, fillets and
chamfers at nominal sizes. You get a **STEP**, a printable **STL**, deviation
maps, the Banana Scan project, a report that states the target, the score
reached and everything inferred, and an **inspection report as a PDF** — the
colour map with every place over tolerance called out, the sizes against
standards, and what was measured or inferred. Nothing is rounded up.

The engine is [Banana Scan](https://github.com/Uname-a/banana-scan), a fork of
ScanRuler, built from source in `engine/`. An AI model of your choice drives
it. It reads Banana Scan's own reverse-engineering guides, measures the scan,
builds the part feature by feature and checks every step against the scan.
It also **predicts what the scanner missed** (bores it couldn't see into,
undersides, dark or shiny spots, broken-off pieces) from the part's own
symmetry, repeats, neighbouring walls and standard sizes. Those regions are
marked *inferred* in the report.

Everything it does, and what is planned: [FEATURES.md](FEATURES.md).

## Install

| | |
|---|---|
| Windows | run `Scan2CAD-Local-Setup-<version>.exe` |
| Linux | `chmod +x Scan2CAD-Local-<version>-x86_64.AppImage` and run it, or `sudo apt install ./Scan2CAD-Local-<version>-amd64.deb` |

The app is self-contained: Chromium, Node, the engine and a local model
runner (llama.cpp, Vulkan: NVIDIA, AMD and Intel GPUs) are inside it. Local
models are downloaded on first use into `%LOCALAPPDATA%\Scan2CAD Local\models`
(Windows) or `~/.local/share/Scan2CAD Local/models` (Linux).

On Windows the installer ends with the AI model's setup: run it on this computer
(it checks the local runner and that your GPU's driver lets it use the GPU,
and links to the driver when not), with a cloud provider, or not now; choose
GPU, CPU or Auto; and the model is downloaded, checked and put in use. On
Linux, and after a silent install (`/S`), the same setup opens on first
start. Settings → AI model → **Run the setup again** changes any of it.

The installers are not code-signed. Windows SmartScreen will warn on first
run: choose **More info → Run anyway**. On Linux, the AppImage may need
`--no-sandbox` where unprivileged user namespaces are disabled.

## First run

1. **Choose the AI model.** Two ways:
   - **On this computer (no account, nothing leaves it).** The setup card
     reads your GPU and offers the best model that fits it, with one
     button: **Use it** when that model is already on the computer (models
     you downloaded in LM Studio are found and reused), or **Download and
     use it** (a one-time download from Hugging Face, checked against its
     SHA-256). The app runs it with its own built-in runner, llama.cpp,
     nothing to install, at the largest context your GPU holds. Settings →
     AI model → *This computer (built in)* lists every model with whether it
     fits your GPU. If other programs are using GPU memory when a job
     starts, the app picks a smaller context and says so in the job log.
     Ollama and LM Studio work too, when installed.

     **Run models on** chooses where a local model runs:
     - **GPU**: the fastest. A model larger than the GPU's memory spills
       into RAM, which slows it down — least for a mixture of experts,
       which keeps every layer on the GPU and only some of its experts in
       RAM.
     - **CPU only**: uses all the RAM, so larger models fit, but much slower.
     - **Auto** (the default): the app reads this computer (GPU memory,
       RAM size, type and speed, cores) and estimates each model's speed
       and how long a typical part would take. It picks the best model
       that finishes a part in about 30 minutes, and runs it the faster
       way.

     Mixture-of-experts models (gpt-oss, Qwen3 30B A3B) read only a tenth
     of themselves per word, so they run at a usable pace on a CPU with
     plenty of fast RAM. Dense models of the same size don't. A computer
     with no GPU and 128 GB of DDR5 runs gpt-oss 120B this way; one with a
     16 GB GPU and 64 GB of RAM runs it on the GPU with most of its experts
     in RAM, at about 10 words a second (estimated); Qwen3 30B A3B runs that
     way at 24 (measured), half again as fast as spilling whole layers. Each
     model in the list shows where it would run, its estimated speed and
     minutes per part, and the settings say why Auto chose what it did.
   - **A cloud provider.** Pick one, paste a key, press **Load list**,
     choose a model that uses tools, then **Test the model**: OpenRouter,
     Anthropic, OpenAI, Google Gemini, DeepSeek, xAI, Mistral, Groq, or any
     OpenAI-compatible URL. The setup takes the key too, and checks it with
     the provider before keeping it. Keys are kept encrypted by the system's
     secure store (Windows DPAPI, the macOS Keychain, the Linux keyring),
     readable only by your account on this computer, and sent only to their
     provider. Settings says where each key is kept.

   You can also skip the model: a built-in route then builds an extruded
   profile, or for a turned part a revolved one, with the rounds it reads
   off the scan and the round holes it shows drilled, which suits prismatic,
   sheet and turned parts only. Its extruded profiles come
   dimensioned as measured, and the
   extrudes' lengths and the rounds' radii are parameters (`len_x`,
   `r_round`…), so the part can be changed under **Features** without a
   model.
2. **Start the engine.** It asks once: what the model reads (measurements,
   pictures of the part, file names, and the description, hints and photos you
   give) goes to that model's provider, unless the model runs on this computer.

**Look first:** a scan dropped on the window is shown before anything runs:
the 3D view has it as its file does, with its size and the units it is read
in. Say what it is for, set its units or a tolerance, and use the tools over
the view — **Measure**, **Prepare** (a box to keep, dragged by its sides; a
brush for what is not the part; smoothing) and **Hints** — then press
**Build this part**. All of
it goes with the run. Several scans dropped together wait in the list, and
**Start all** runs them. To have dropped scans start at once instead, turn
off "Show each scan before it runs" in Settings → Pipeline.

**Standard sizes:** the report lists every hole and peg with its diameter as
built and as the scan has it, beside the nearest standard size (ISO and ANSI
clearance holes and tap drills, socket-head counterbores, bearing seats and
shafts, thread diameters) and whether it was snapped to it. A standard counts
only within ±T of the scan; a snap further off says "check it".

**To print:** each part comes as a STEP for CAD, and an STL and a 3MF to
print. Threads in the STL and 3MF are 0.15 mm looser than drawn, so they
print and screw in (Settings → Pipeline; the STEP keeps them nominal). In
the desktop app, **Open in OrcaSlicer** (or Bambu Studio, PrusaSlicer, Cura:
whichever is installed) opens the 3MF in it. **More files → Slice and
print…** slices it here with OrcaSlicer, Bambu Studio, QIDI Studio or PrusaSlicer and your
own settings there, and sends the job to a printer on your network (Settings →
Printers: OctoPrint, Klipper, PrusaLink, Bambu Lab in LAN mode) or saves it.

**Photos of the part:** a scan does not show everything. Add photos under the
description (drop, paste or pick them; JPEG, PNG or WebP, eight at most) and
say what each shows: the part as it was scanned, before it broke or another like
it, or a side the scan missed. The AI model builds what they show there, its
sizes from the scan, from symmetry or from standard sizes: what it made so is
listed as inferred, with its photo. Place, time and camera are taken out of the
file first. Photos can also go with a change asked for, on the command line
(`--photo`) and in the inbox, where a picture named after the scan
(`bracket.jpg`, `bracket before.jpg`) goes with it. With no AI model, or one
without vision, nobody looks at them, and the app says so.

**Broken parts:** under "Is it broken?" in the details, choose **rebuild it
whole** or **make only the missing piece**. The AI model finds the break and
rebuilds the part across it, mirroring the surviving side where the part is
symmetric. A replacement piece is cut at the break and set back from it by
the fit clearance (0.2 mm by default), so it fits against the broken part;
it is the STEP and STL, with the whole part beside it (`_whole.step`,
`_whole.stl`). Marking a symmetry plane as a hint helps where the break
hides it.

**Marker dots**, Revopoint's 6 mm tracking dots and the 3 mm aftermarket ones
for small parts, are found on each scan,
cut out and filled to the surface round them before anything is measured, and
listed in the report as omitted. A dot at a part's edge is left alone. It's on
by default; turn it off in Settings → Pipeline.

Then drop scans on the window. Before dropping, you can open **Details for
the next scan** and describe the part (material, process, known sizes, what
the scanner missed), set a tolerance, or give the scanning spray's thickness
(the scan is shrunk by it before measuring). The file's units are what you choose there,
else what its header says, else millimetres. A tiny part with no unit stated
is never rescaled by itself: the results offer to run it again in inches. The model takes your description
over its defaults.

**Inbox:** anything saved into `Documents/Scan2CAD/Inbox` is processed by
itself. Point Revo Scan's export folder there. An OBJ with its MTL and
textures counts as one scan. Scans saved into a folder named `Clean` inside
it are cleaned instead of modelled, with the cleanup preset Settings choose
(Standard by default), and those in `Clean/Fine detail` (any preset's name)
with that preset. `scan2cad --clean` does the same from the command line.

**Sections:** under the 3D view, the part cut across X, Y or Z (a quarter,
the middle, three quarters of the way): its outline over the scan cut at the
same plane, each scan point coloured by how far it lies from it. **Download
DXF** gives the section to sketch on in CAD — the outline as lines, arcs and
circles, the scan as points. The inspection report has the three through the
middle.

**Keep the scanner's coordinates:** a part is squared to its own axes for
modelling; tick "Keep the scanner's coordinates" (New scan → More details,
or as the default in Settings) and its STEP, STL and 3MF come out where it sat
in the scan instead, as Revo Scan wrote it. Scan the parts of an assembly
together, and the parts modelled one by one line up in CAD.

**A part scanned in pieces:** a part scanned in two goes — its top, then
turned over for its underside — comes as two files. Tick "These scans are one
part, scanned in pieces" in New scan, once both are in it:
one job, each piece placed on the largest where the two share surface and
merged into it before anything is measured. Pieces with a good band of
surface in common place best; one that cannot be placed is left out, and the
scan check says so.

**If the app stops mid-run** (a crash, a restart, the power): the run kept
a checkpoint, and on the next start it reads **cut short**. **Pick up where it
stopped** carries on from the AI model's last saved work (saved every few
turns), its turns and spend so far counted; **Start again** runs it afresh. A
change cut short is kept in its words, to make again.

**Open with:** right-click a scan in the file manager → Open with →
Scan2CAD Local. The installer adds the app to that list for STL, PLY, OBJ,
3MF and point clouds, without making it their default. The scan starts as a
job at once.

**Your OK before money is spent:** a part nobody pressed a button for is not
built with an AI model that costs money until you say so: a scan from the inbox
or opened from the file manager, and any part still waiting when the app was
closed. It waits in the list with the model's name and two buttons, to build
with that model or by the built-in route, and the other parts go on. Where you
start a part yourself, the model is named beside the button.

**Command line:** `scan2cad` in the install folder (Windows:
`%LOCALAPPDATA%\Programs\Scan2CAD Local\scan2cad.cmd`; Linux: `scan2cad`
beside the app) runs scans through the app as it is set up — its AI model and
keys — for a batch overnight:

```
scan2cad D:\scans\*.stl --out D:\cad
scan2cad bracket.stl --tolerance 0.05 --units in
scan2cad D:\assembly --scanner-coordinates --out D:\cad
scan2cad top.ply underside.ply --pieces
scan2cad D:\scans --no-wait
scan2cad D:\scans --preset "PLA bracket" --route builtin --json
```

Each part's files land in `<out>/<scan name>/` (by default a folder beside the
scan, "<scan name> CAD"), with one line per scan and an exit code: 0 when every
scan came out as a part. `--preset` takes a preset's details as saved in the
app, `--route builtin` builds with the built-in route alone (no AI model,
nothing spent), and `--json` writes one line of JSON per scan for a script to
read. When the app is not running it is started without a window and closed
again after; start it once first to accept the engine's note.
`scan2cad --help` lists the rest.

**Into your CAD program, editable:** beside each part's STEP are
`<part>_freecad.FCMacro` and `<part>_fusion.py`. They build the part again
from its feature tree, as features you can change: sketches, extrusions,
revolves, booleans, rounds, chamfers, holes, drafts, shells and mirrors, with its parameters (a
spreadsheet in FreeCAD, user parameters in Fusion). In FreeCAD: Macro →
Macros… → Execute (or open the file and run it). In Fusion: Utilities →
Add-Ins → Scripts and Add-Ins, the + beside My Scripts, then this file's
folder. What a script cannot build (a thread, a freeform body, in Fusion a
sketch that leans to the axes) comes in as the body it made, from a STEP the
script carries, at its place in the tree, and the steps after it are built on
that; the script says at its top and when it runs which they are. The
SOLIDWORKS macro names them instead; the STEP holds the whole part.

**After each part:** Settings → Inbox → "Copy each finished part to" copies
each part the inbox makes to a folder of its own there. In the desktop app,
File → Run a program when a part finishes… picks a program or script of
yours (a `.cmd`, `.ps1`, an executable): it is run with the part's folder,
its job id, how it came out and its name (also as `SCAN2CAD_OUT`,
`SCAN2CAD_JOB`, `SCAN2CAD_STATUS`, `SCAN2CAD_NAME`), and what it prints goes
to the app's log. Only that menu sets it: no page or request can. In a
`.cmd` or `.bat`, read the name from `SCAN2CAD_NAME` in quotes or with
delayed expansion (`!SCAN2CAD_NAME!`): a name holding `%` arrives empty as
`%4`, so it cannot run as a command.

**Your own AI agent (MCP):** Claude Code or Claude Desktop on your Claude
subscription, Codex, or any MCP client can model a part in the app's place.
The install folder has an MCP server, `scan2cad-mcp`, beside `scan2cad`.

Settings → AI model lists the ones on this computer, with a **Connect** button
for each; so does the first-run window ("An AI app you already have").
Connect runs the agent's own command, shown beside the button, and then says
"Ready" once the app's MCP server answers. **Disconnect** takes the entry out
again. No API key is needed: the agent runs on your own plan with its maker,
uses up that plan's limits, and what it reads of a scan goes to that maker.

By hand, add it once, with the launcher's full path (your own user name in it):

```
claude mcp add --scope user scan2cad -- "C:\Users\<you>\AppData\Local\Programs\Scan2CAD Local\scan2cad-mcp.cmd"
```

Write the path out. `%LOCALAPPDATA%` is filled in only by the classic Command
Prompt: from PowerShell or Git Bash it is saved as written, and the server
then fails to connect.

In Claude Desktop, Settings → Developer → Edit Config, under `mcpServers`:
`"scan2cad": { "command": "C:\\Users\\<you>\\AppData\\Local\\Programs\\Scan2CAD Local\\scan2cad-mcp.cmd" }`.
On Linux, the command is `scan2cad-mcp` beside the app.

Then ask your agent to model a scan ("model D:\scans\bracket.stl with
Scan2CAD Local"). It calls `scan2cad_start`, and the app prepares the scan as
for any run (repair, alignment, tolerance), then hands it the brief the app's
own model would get. The agent models the part with the same tools
(`banana`, `banana_batch`, `banana_tools`) and calls `finish`. The app then
checks the part, reviews it against the scan and exports it, as it does any
part. The files are copied beside the scan ("<scan name> CAD") and the job
appears in the app as built by "your own AI agent".

Settings → AI model also has the commands to copy ("By hand, or another MCP
client"). To start from the app instead, tick "Model new scans with an AI app
you already have" there, or "Model it with your own AI agent" under "New scan
→ More details" for one scan, and drop the scan. It is prepared, then waits
at the modelling step for up to 30 minutes, counted down on the part's page.
**Open in Codex** there opens your Codex in a terminal window with the request
in it; for the others, **Copy the request** and paste it to your agent. It
calls `scan2cad_join`, and the page shows who is at it and each step. "Go on
without it" builds the part without an agent. Its files stay in the app.

Your agent can also use the app as it is, without modelling: ask it to
"build D:\scans\bracket.stl with Scan2CAD Local the app's own way"
(`scan2cad_build`: the app's AI model as set up, or its built-in route), to
change a finished part in words (`scan2cad_change`), to read or set its
numbers (`scan2cad_tree`, `scan2cad_set`, which can add a round, chamfer or
hole), or to read its report (`scan2cad_report`); to place hints on the scan
(`scan2cad_hint`) and set which way the part sits, or have it stood
square (`scan2cad_axes`). It can
also clean a scan's point cloud itself, step by step (`scan2cad_clean`).

The agent's thinking runs in its own client, on your account. The app calls
no AI provider for it and never holds your login, so nothing is spent from
the app's limits. A job waits up to 30 minutes for a call before going on
without the agent. The app must be running, or it's started without a window.
Start it once first to accept the engine's note. Every tool and its inputs:
[docs/api/mcp.md](docs/api/mcp.md).

Results are in `Documents/Scan2CAD/jobs/<job>/out/`, or use the buttons in the
app.

**Moving the 3D view:** pick the mouse style you know beside **Fit**, and the
view moves as that program does by default:

| Style | Turn | Pan | Zoom | Fit |
|---|---|---|---|---|
| Scan2CAD | middle-drag | right-drag, Ctrl + middle | wheel | F |
| Fusion | Shift + middle | middle-drag | wheel at the pointer, Ctrl + Shift + middle | double-click the wheel, F |
| SolidWorks | middle-drag, arrows (15°, Shift 90°) | Ctrl + middle, Ctrl + arrows | wheel at the pointer (away zooms out), Shift + middle, Z / Shift + Z | double-click the wheel, F |
| FreeCAD | middle + left (or right) held | middle-drag | wheel at the pointer | V, F |

In every style keys 0–6 turn to the standard views (0 iso, 1 front, 2 top,
3 right, 4 rear, 5 bottom, 6 left); with SolidWorks, Ctrl + 1–7 too (front,
rear, left, right, top, bottom, iso). A left click picks a point.

**The view cube** in the corner of the 3D view, on the cleanup page and in
Studio too, turns with the part: click a side to look from there, drag it to
turn the part. **Cutaway** (Engineer:
Show; Simple: More tools) cuts the view open to look inside, never the part.

**Studio:** a finished part worked on by hand, in a window of its own, with
every tool of the engine: a ribbon of tools, the part's objects and history
beside the view, a box for the tool in use. Open it with **Studio** under
Edit in Engineer, or **Edit in Studio…** under ⋯; **Update the part** there
keeps the result as a new version. The plan behind it: [STUDIO.md](STUDIO.md).

**Cleaning a scan by hand:** the cleanup page has its tools in a strip at the
view's foot, with Revo Scan's keys: rectangle, polygon, lasso, piece, clip and
a cutting plane select points, or a made mesh's triangles, and Delete takes
them away as a step that can be undone. Help → Keyboard lists the keys.

**The 3D view** shows the finished part coloured by its distance from the
scan: green within tolerance, yellow to red where the scan stands outside the
part (the part is too small there), cyan to blue where it lies inside (too
big), and grey where no scan was near: surface that was inferred or not
scanned. Set the tolerance and the colour range beside it, click the part to
read the deviation at a point, and show the scan's points to see them coloured
the same way. The shares under it (the part's surface and the scan's points
within tolerance) are Banana Scan's own readings.

**Axes:** the 3D view shows the part's axes (X red, Y green, Z blue). Choose
which way is up and which way the long side runs; the view turns to show it,
and **Run again with these axes** rebuilds the part in that pose. Tick "Let me
check the axes and mark the scan before modelling" in the details and a job
waits after alignment, before any AI is used, for **Model with these axes**.

**A raw capture, straight to its STEP:** with Settings › Pipeline › "Clean
the scan before modelling" on, a scan with its table, marker blocks or a
clamp still in it, a part in several scans, or a project fused from its
scanner's frames is first cleaned as Clean a scan's one click does, then
modelled, in one job. The part says what was taken. **Open the cleanup**
shows it; change it there and **Build the part again**. Where the app is not
sure of something it took, the job waits: **Go on as it is**, or open the
cleanup. Off unless you choose it.

**Scan check:** before modelling, a box at the top of the job says what in
the scan may lead the model wrong: two layers of scan facing the same way a
fraction of a millimetre apart (two passes not aligned to each other in Revo
Scan, or the part moved), faces that should be parallel leaning apart
(tracking drift along a long part, or a real taper), or a large face bowed.
Tick "check the axes" when you start a job to see it before anything is
modelled.

**Prepare** under the 3D view, while a job waits for its axes or on a
finished part: tick **Keep only inside a box** and set its sides (it is drawn
as you type) to cut away a turntable, putty or the table; smooth the scan
lightly or more; fill its holes up to a size. **Apply and show** runs to the
axes check again, in seconds and with no model, so you see the scan as it
will be modelled. The report lists what was cut away as omitted.

What a box cannot cut — putty on the part, a clamp, a second part beside it —
is brushed away there: **Brush** paints over it (its size on the slider, or
[ and ]), **Lasso** draws round it, each marking or taking back, with Undo
and Clear and the share marked said beside them. Both take only what you see;
**Through the part** takes what lies behind as well. The left button marks,
the others move the view; from the keyboard the arrows aim the brush and
Space paints. The marks are kept with the part, for meshes and point clouds
alike (a point cloud's are cut off the skin meshed from it), and what is
marked is gone before the scan is aligned, modelled and measured against.
Your file is not changed. More than 95 % of a scan cannot be marked away.

**Measure** under the 3D view: pick Distance, Angle or Radius and Ø, then
click two or three points on the part or the scan. Each measurement is drawn
in the view with its value and listed under it (a distance with its X, Y and
Z parts); × takes one away, Clear takes them all.

**Hints:** tell the run what the scan cannot. Pick a kind under the 3D view,
press **Place on the scan** and click the spot:
- **A feature**, in words: "a Ø8 bore, through", "M5 thread", "this face is
  flat". The AI model takes it as a fact.
- **Ignore this area**, with a radius: putty, a clamp, the turntable. It is
  cut out of the scan before anything else and listed in the report as
  omitted.
- **Symmetric here**: the part is mirror-symmetric about the plane through
  the spot, square to X, Y or Z.

Place them while a job waits for its axes, or on a finished part, then **Run
again with the hints**. They stay on the same spot of the scan when the part
is run again in other axes or units. The built-in route (no AI model) uses
the areas to ignore only.

**What the model assumed** lists the regions the AI model inferred where the
scan saw nothing, with its evidence. Tick **Inferred** in the 3D view to see
them: the part is amber where no scan is near it, and each region is numbered
where the model said it is. Choices that could fairly go the other way ("the
Ø6 bore runs through", or "blind, 12 mm deep") each have a button: the AI
model rebuilds the part that way, as **Ask for a change** does, and **Switch
back** undoes it.

**Where each face comes from:** each feature in the list says how much of it
the scan backs: *measured* (at least 80 % of its faces' surface within ±T of
the scan), *partly measured*, or *inferred* (little or no scan near it). The
report has the table by feature, and lists what was omitted from the scan
(the regions the model skipped, marker dots, areas you marked to ignore).

**Features** lists what the part was built from, in order: sketches,
extrudes, revolves, fillets, holes and the rest, each with its number (an
extrude's depth, a fillet's radius, a hole's diameter), the sketches'
dimensions, and the model's parameters. Change any of them and press
**Rebuild with changes**: the part is rebuilt from its Banana Scan project,
measured against the scan again, and its STEP, STL, pictures and report are
made again. A number that follows a parameter is changed through the
parameter. A change that cannot be built leaves the part as it was. The part
as first built is kept as `_as-built.bananascan`; **Back to the part as
built** returns to it.

**Ask for a change** (above the features) takes the change in words: "make
the two mounting holes Ø8 mm, through", "add a 1 mm fillet on the top edges".
The AI model opens the part's project and makes that change, and only that,
with the fewest edits. It checks the solid and reviews it against the scan,
and the part is exported again. Your words outrank the scan. A change the
model cannot make leaves the part as it was and says why. It takes up to
25 model turns, or fewer if the turn budget is lower.

### Optional settings

- **Language**: beside the Settings title. English, Deutsch, Français,
  Español, Italiano, Português (Brasil), Polski, 日本語, 简体中文 or 한국어;
  Automatic follows this computer. The page, the setup, the tray menu and
  notifications (from the next start), the inspection PDF and the AI
  model's notes follow it; the activity log and the Markdown report stay
  English.
- **Second opinion**: a second model, from any provider, reviews the finished
  part against the deviation map and pictures. It suggests corrections, which
  the first model checks with measurements and applies. It runs once, only
  when the target wasn't met.
- **The model**: a frontier model with tool use does this best — the model
  list marks Claude Opus 5.5 and 6.1 Sol, for instance, where your provider
  offers them.
- **Turn budget**: how many model turns a part may take, 70 at most (and by
  default). When it runs low, the model is told to wrap up: make sure the best
  solid is valid, review it once more, and report what is still open.
- **Spend limit per run**: $5 by default. At 80 % of it the model is told to
  wrap up; at the limit it is stopped and the part is left as it stood. It
  applies where the cost of a call is known: OpenRouter says it, Anthropic's
  models are priced from its list prices, and a model on this computer costs
  nothing; 0 for none.
- **Show the engine window** to watch the model work in Banana Scan live.

### Point clouds

A point cloud — a PLY without faces, ASC, XYZ or PTS text, a long-range
laser scanner's PTX (each scan through its transform, read in metres), an
E57 (every scan through its pose, the points the scanner marked invalid left
out) or a LAS (1.0 to 1.4, in metres, or feet its coordinate system names
turned to metres) — works as it is, with nothing to install. A survey's
cloud far from the origin is moved near it first, said in the report, so
its millimetres survive. LAZ (compressed LAS) is read too, COPC among it:
point formats 0 to 3, 6 and 7. Points with near infrared or waveforms, and
files of the first LASzip programs, are refused with the way round: save it
as LAS, PLY or E57 in CloudCompare first. A LAZ damaged on its way is refused;
as the format has no checksum, a changed byte passes now and then and moves or
recolours a few points, or one chunk of them. One cut off
gives the points that are whole, and the log says how many. A cloud with no normals
gets estimated ones, turned to face outward, so an open side can still be
closed. Each point becomes a small triangle lying on the
surface (normals from the file, or estimated from each point's neighbours),
and Banana Scan wraps one closed skin round them. The wrap's gap widens until
the skin stops changing, so it never falls into the part through a hole in the
scan; narrow grooves and the insides of tight bends can be bridged over, and
the report says how much was. A cloud with a side never scanned — the end a
part stood on — lets any wrap inside; with normals in the file (Revo Scan
writes them) it is then closed here instead, across that side, and the
report says how much surface was drawn where there were no points. A mesh export from Revo Scan keeps the most
detail where you have the choice.

## Honest limits

- Prismatic, turned and sheet parts come out best. Freeform surfaces (grips,
  organic shells) become fitted surface patches, not a designer's model. The
  report says so.
- A run costs model tokens: often a few dollars per part on a frontier model,
  and less on cheaper ones, which are also less able. The turn budget and the
  spend limit cap it.
- "Not done" means the target wasn't reached. You still get the best solid,
  with the open places listed. Open the `.bananascan` project in Banana Scan
  to finish by hand.

## Develop

```
scripts/setup.ps1          # or scripts/setup.sh — clones and builds the engine, installs everything
node scripts/fetch-llama.mjs  # the pinned llama.cpp runner into vendor/llama (the build scripts do this too)
node scripts/build-revopoint-hid.mjs  # the Revopoint add-on's helper (MSVC or cc; the build scripts do this too, and an installer is refused without it)
node scripts/build-camera-reader.mjs  # the scanner add-ons' camera reader (MSVC or c++; the same)
node scripts/build-capture-helper.mjs  # the scanner add-ons' graphics card helper (MSVC or c++; the same; --kernels after a change to its .cu, which needs the CUDA toolkit)
npm --prefix desktop start # the desktop app from source
node server/src/main.js --open   # the service alone; the engine page then runs in your Chrome/Edge
npm --prefix server test   # unit tests
node server/bench/run.mjs --port 8470 --token <token>  # the reference bench, against a running app
node server/scripts/i18n-extract.mjs  # gather the page's English into server/public/locales/en.json
```

Translations: English is the source. The page's HTML is translated as it
stands (an element marked `data-i18n-html` whole, with its markup; one marked
`data-i18n-skip` not at all), and the code passes its words through `t()`,
`tn()` for a count, or `mark()` for a word shown later
(`server/public/i18n.js`). After changing a text, run the extract script; it
lists what each language lacks. The nine translations are on hold since 23
December 2026: a text a language lacks is shown in English, and
`server/test/i18n.test.js` says how many there are and checks only those it
has, for the same {names} and tags. With `TRANSLATIONS_ON_HOLD` there set to
false it fails again until `server/public/locales/<code>.json` has every text.

Layout:

| Folder | What |
|---|---|
| `engine/` | Banana Scan (public, AGPL), a git clone at the commit `engine.json` pins. Built to `engine/dist`; `engine/mcp` is its agent server |
| `server/` | The service: job queue, pipeline, LLM providers and agent, inbox, the web UI (`public/`) |
| `desktop/` | The Electron shell: hosts the service, the engine page in a hidden window, and the installers (`electron-builder.yml`) |
| `scripts/` | Setup and installer builds |
| `server/bench/` | The reference bench: parts of known shape made into scans, each model scored against their true sizes ([README](server/bench/README.md)) |

How the app and Banana Scan connect, with diagrams of the processes, the
pairing, a job's path and the engine's pin: [docs/architecture.md](docs/architecture.md).

Driving the app from outside its window — the MCP server's tools, every route
of the HTTP service, the event stream, the token and the command line — is in
the API reference: [docs/api/README.md](docs/api/README.md).

How a job runs (`server/src/pipeline.js`):
ingest → engine → open → inspect (`scan_qa`, `mesh_inspect`) → repair (specks, small holes — a bore's open end left open) → align (`align_auto`, reduce)
→ model (the agent, or the profile route) → review (`reverse_body_review`) → export STEP + STL → verify the STL independently → report.

The service listens on 127.0.0.1 only and refuses requests with a foreign
Host or Origin. Its API also needs a token made at each launch: the desktop
app's windows carry it as a cookie, and `node server/src/main.js` prints an
address with it (`?t=…`; the page swaps it for a cookie). Set
`SCANLOCAL_API_TOKEN` to choose it, for scripts (an installed app takes it only
when started with `--devtools`); scripts send it as the
`x-scan2cad-token` header. The engine's agent server runs on its own port (7417) and
token, so it never clashes with a Banana Scan MCP server you run for another
tool on 7317.

**GPU switches.** The desktop shell starts Chromium with
`enable-unsafe-swiftshader` (`desktop/main.cjs`). It is the price of WebGL for
the engine page everywhere: it falls back to SwiftShader, WebGL drawn on the
CPU, where there is no usable GPU at all (a virtual machine, a remote desktop,
a driver Chromium refuses). Chromium's switches are per process, so it applies
to every window of the app, not just the engine's. What it costs: SwiftShader
is slow, so a big scan turns and fits slowly; and it widens what a hostile page
could reach through WebGL, which is why Chromium keeps it off. Until 14
December 2026 the shell also passed `ignore-gpu-blocklist`, which used a GPU
whose driver Chromium has blocklisted; it was dropped (GPU.md, GP24), since a
blocklisted driver can draw wrongly, hang, or crash the GPU process, and the
page now falls back to SwiftShader by itself and says so. Where the browser
refused a card the system has, the "Engine graphics:" line names it and its
driver and says that updating the driver may let it draw there. The app's windows only ever load the
service's and the engine's own pages on 127.0.0.1 (links elsewhere open in
your browser), so the content WebGL sees is the app's and your scans.

The service run on its own (no desktop app) hosts the engine page in a
headless Chrome or Edge of its own, started with `enable-unsafe-swiftshader`
only: the page draws on the graphics card, and its WebGPU has the card for
the engine's searches (GPU.md, GP3). Until 14 December 2026 it was also
started with `use-angle=swiftshader`, which drew everything in software.
Set `SCANLOCAL_ENGINE_GRAPHICS=software` to have it so again (a test that
compares pictures, a driver that draws wrongly); a page that does not come
up on the card is started once more in software by itself, and so is one
that lost its graphics context twice, before the next run. Either way the
service's log says what the engine draws with, in a line that starts
"Engine graphics:".

Settings › Engine › Engine graphics chooses it by hand (GPU.md, GP5):
**Auto** (the default, as above), **Graphics card** (never moved to software
by the app: a page that does not come up there fails, as before 14 December)
or **Software**. In the desktop app, Software turns off the graphics card for
the whole app as it starts (Chromium draws every window in one process), so
a change there is taken at the app's next start; the app cannot move its
engine window to software by itself, and its log says to choose Software
when the page has lost its graphics twice. The line that says what the
engine draws with, and how many times it lost its graphics, is under the
setting and in the diagnostics bundle.

"Clean the scan" has its own searches done on the card too (GPU.md, GP15):
each point's nearest neighbours, for clouds of 100,000 points and more. They
run on a page of the service's own, never shown and closed after a minute
without work: a hidden window of the desktop app, or a second headless browser
when the service runs on its own. The card only says which points are near; the
distances and everything after are worked out on the processor, so a cleanup
gives the same cloud to the last bit with a card or without. Closing a large
cloud into a mesh asks the card too, for what lies inside the part (GP17), and
gives the same mesh. Where there is no
card, on Software, or when the card fails or answers wrongly, the processor
does the search, and the job's log says which did.

Security problems: see [SECURITY.md](SECURITY.md).

## Build the installers

```
scripts/build-windows.ps1        # → dist-desktop/Scan2CAD-Local-Setup-<version>.exe
scripts/build-linux.sh           # on Linux → AppImage + .deb
scripts/build-linux-docker.ps1   # the Linux ones from Windows, in Docker
```

`.github/workflows/installers.yml` builds both on GitHub; start it from the
Actions tab (`gh workflow run installers.yml --ref main`). It builds from
`main` or a `v<version>` tag on it, nothing else, and needs no secrets: Banana
Scan is public and is checked out at the commit `engine.json` pins. Each
build is started once and runs the sample part through its own command line
before it is kept (`scripts/smoke-app.mjs`, which also runs locally:
`node scripts/smoke-app.mjs --app dist-desktop/win-unpacked`). The run ends
with a draft release: the installers, `SHA256SUMS.txt`, the SBOMs and the
update manifest, the version's changelog section as its notes. Read it, sign
the manifest and publish it.

**Updates in the app** come from this repository's latest GitHub release. Its
`latest.json`, signed on your own computer, names the installers, and the app
checks both before it installs anything. A release published without that
file stops updates until it is added. Publishing a release and replacing a
leaked key are in [docs/updates.md](docs/updates.md).

**Moving to a newer Banana Scan** is deliberate: set `commit` in
`engine.json`, run the setup script (it checks that commit out and rebuilds),
run `server/test/engine.test.js` (it names each tool that is new or takes a
file in a new way: look at it and add it to `REVIEWED` in
`server/src/enginetools.js`), run a job or two, and rebuild the installer. The
installer build refuses an
`engine/` at any other commit, so the Banana Scan source it bundles is always
the source of what ships.

## License

Scan2CAD Local (`server/`, `desktop/`, `scripts/`, `native/`) is free
software under the **GNU AGPL-3.0-only**, © 2026 Uname-a: see
[LICENSE](LICENSE). Free to use, change, run for others and pass on. If you
give it to anyone, or let people use your version over a network, that
version's complete source must be available to them under the same licence.

Want it inside closed-source software, or run for customers without
publishing your changes? **Commercial licences are available**: see
[COMMERCIAL.md](COMMERCIAL.md). They cover the app's own code, not what it
includes from others, and a contribution is taken only with an agreement that
keeps both licences possible. New source files carry the SPDX header as their
first line: `// SPDX-License-Identifier: AGPL-3.0-only`.

Every installer carries the app's own source (`resources/app-source.zip`,
`resources/APP-SOURCE.txt`): the service, the desktop shell, the native
helpers, the build scripts and the tests, as the build was made from them.
Planning and audit papers are left out, each by name. Both lists are in
`desktop/build/after-pack.cjs` (`SOURCE`, `PAPERS`), and a new file at the
top level or in `docs/` has to be put in one of them: the build and
`server/test/appsource.test.js` stop on a file in neither. A build for
yourself from a checkout git cannot read (a worktree inside Docker) is made
with `SCAN2CAD_NO_APP_SOURCE=1`, and says so in `APP-SOURCE.txt`.

Banana Scan, the engine in `engine/`, is a separate program, also free
software under the GNU AGPL v3, and mostly another author's work (a fork of
ScanRuler by Stefan Hermann, CNC Kitchen): a commercial licence for the app
cannot cover it. The app starts it as its own process and talks
to it only through its agent server's public protocol (MCP) and the page's
WebSocket. Every installer carries Banana Scan's complete source for the exact
commit it was built from (`resources/engine-source.zip`,
`resources/ENGINE-SOURCE.txt`) and its licence; the build refuses to run from
an engine with uncommitted changes, so that source always matches. `NOTICE.md`
and the generated `resources/THIRD-PARTY-NOTICES.txt` list every third-party
component and its licence.

Keep it that way: no Banana Scan code or guide text copied into the app's
folders, and Banana Scan changes made in its own repository. That line is
what lets the app's own code be licensed commercially.
