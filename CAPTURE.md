<!-- SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary -->
# Scan2CAD Local: scanning in the app, the plan

Written 2 December 2026, on the branch `revopoint-capture`. A plan for one
goal: the Revopoint MetroY Ultra connected to this app, by cable or by Wi-Fi,
and the whole way from scanner to CAD part and inspection report in one
window, with what Revo Scan 6 and Revo Measure do matched along the way.
Nothing here is built yet; it is the list, the order and the questions.

## The short version

- **The back half exists.** Cleaning a cloud, meshing it, modelling the part
  and inspecting it against a STEP are in the app today (`CLEANUP.md`,
  `FEATURES.md`). What is missing is the front half: talking to the scanner
  and turning what its cameras see into points.
- **Revopoint offers no way in for this scanner.** Its paid scanner SDK
  ($2,000 a device) covers POP, MINI, RANGE and INSPIRE, not the Metro
  scanners. Forum questions about a MetroX SDK were answered with "contact
  customer@". No other program supports a MetroY, and nobody has published
  how one talks.
- **The scanner itself is not locked away.** On this computer it shows up as
  two ordinary USB cameras and a control channel, on Windows' own drivers.
  Revo Scan 6 keeps every scan's raw frames and the scanner's calibration in
  the project folder. Both were seen here on 2 December.
- **Three routes, built in this order**, each useful without the next:
  1. **The bridge.** Revo Scan 6 scans; the app takes the scan the moment it
     is fused, with no export, and carries on to the part. Small, and it
     reads only your own files.
  2. **Own fusion.** The app builds the cloud itself from the frames Revo
     Scan saved: any point distance, bad frames dropped, a reading of how
     sure each point is. Only if the frames file turns out readable.
  3. **Direct.** The app drives the scanner: connect, preview, laser modes,
     markers, live cloud, turntable. The largest thing this app has taken
     on. Revopoint's own version of it is some forty libraries.
- **A gate before the large spend.** Phase 0 is about a week with the
  scanner plugged in, ending in a written go or no-go for routes 2 and 3 on
  measured facts, with a lawyer's read in hand.
- **The graphics card does the heavy work, on NVIDIA's CUDA**: finding the
  laser lines, placing the markers, fusing the frames. Every step has a
  slower twin on the processor, so a computer with no NVIDIA card still
  works. Other makers' cards come after, if it can be done; there are only
  NVIDIA cards to build and try it on.
- **All three connections**: cable, the scanner's own hotspot (Host), and
  the scanner as a device on your network (Client). The bridge has them
  from the first day, since Revo Scan makes the connection. Route 3 builds
  them itself.
- **Measuring is mostly here already.** Against Revo Measure's list the
  engine has the fits, the deviation map, sections, wall thickness and 8 of
  its 11 tolerance checks. The gaps are a phase of their own that needs no
  scanner and can start at once.
- **Lines that are not crossed**: Revopoint's program files are never
  shipped, loaded or taken apart; its scrambled settings table is not
  decoded; the scanner's firmware is never written; and if the scanner
  wants an answer only Revopoint's program can give before it will work,
  route 3 stops there.

## What it rests on

- **This computer, read on 2 December 2026.** Revo Scan 6.4.5 with Revo
  Measure Basic 1.0.3 inside it, Revo Metro 5.8.8, Revo Design 8.0.129:
  file names, the plain settings files and the licence text, nothing taken
  apart. The 73 Revo Scan 6 projects in
  `%APPDATA%\Revopoint\RevoScan6\Projects`: their layout, the `.revox`
  file, and on a copy of one `frames.dataset` the table names that stand in
  it as plain text. What Windows remembers of the scanner from earlier
  connections.
- **Revopoint's pages**: the Revo Scan 6, Revo Metro, MetroY and Revo
  Measure manuals, the product and download pages, the SDK shop page, the
  user agreement, and the forum. Sources at the end.
- **Other people's notes** on sibling scanners (POP 4, INSPIRE 2, MINI) on
  GitHub: how those talk over USB. None covers a Metro scanner.
- **The app as it stands on `dev`** (6e082bb), and the pinned Banana Scan's
  tool list.

**Limits, plainly.**

- The scanner was not connected while this was written. Everything about
  how it talks is either Windows' memory of it or a sibling model's notes,
  and is marked so below.
- Revo Scan 6 and Revo Measure were read about and their folders looked at;
  neither was driven. The Revo Scan 6 manual is one text for every scanner,
  and Metro support in it is two weeks old (6.4.5, 18 November), so some
  Metro detail comes from the Revo Metro manual.
- The sizes are guesses for work nobody has published doing: reading a
  34-line laser cross in two cameras to a few hundredths of a millimetre.
- There are only NVIDIA cards to try on: here an RTX 5070 Ti with 16 GB,
  driver 617.14. What a smaller NVIDIA card manages is an estimate until
  one is tried, and nothing can be claimed for an AMD or Intel card.
- The CUDA toolkit is not on this computer yet. Installing it is the first
  step of Y54.
- Nothing here is legal advice. Where the law matters it is a decision for
  you with a lawyer (decision 1).

## The scanner, as far as it is known

| | | How it is known |
|---|---|---|
| Model | MetroY Ultra: blue laser, 34 cross lines, 15 parallel, 1 single; 62-line full-field structured light | Revopoint's page |
| Claimed accuracy | 0.015 mm a frame, 0.015 + 0.04 mm × L (m) over a volume, fused down to 0.05 mm | Revopoint's page |
| Working distance | 200 to 400 mm; 152 × 138 mm seen at 200, 332 × 276 at 400 | Revopoint's page |
| Speed | 90 frames a second with an NVIDIA card, 60 on the processor | Revopoint's page |
| Inside | A four-core ARM chip (Rockchip, by its USB vendor number); two cameras for depth as a stereo pair, one 2 MP colour camera | Page, manual, seen here |
| On USB | One device, vendor `2207` product `110C`: `METROY-REVO-DepthCam` and `METROY-REVO-RGBCam`, both on Windows' own camera driver, and one HID channel | Seen here (remembered by Windows) |
| On Wi-Fi | Wi-Fi 6 through the battery grip. Host: its own network `METROY-REVO-XXXXXXXX`, no password, the PC loses its internet. Client: it joins your network, 5 GHz advised. Name, password and region can be set | Revo Scan 6 and MetroY manuals |
| What does the sums | The PC. Laser modes want an NVIDIA card; AMD and Mac cards are not used for them | Revopoint's pages |
| Calibration | A board with coded targets (its code table is a plain file in Revo Scan's folder): accuracy check, two-camera calibration, light-plane calibration, five poses each; ten minutes' warm-up; the Ultra's ball plate check within ±2 °C of calibration temperature | Manuals, seen here |
| Turntable | Two axes, over Bluetooth: 35 to 90 s a turn, tilt ±30°, step angle, direction | Manuals |
| In Revo Scan's settings | Model code `0L8`; working range 200 to 400 mm; laser brightness, gain, colour exposure, white balance | Seen here, in your own settings file |
| Sibling models, same USB numbers | Depth as 16-bit grey frames (640 × 512, or ten raw pictures stacked in one), colour as MJPEG, control and the factory calibration through a camera extension channel | Other people's notes; **not tried on a MetroY** |

Which of MetroY, Pro and Ultra the code `0L8` stands for, and whether the
last row holds for it, is the first thing phase 0 finds out (Y3, Y4).

**What Revo Scan 6 leaves on disk for each scan** (seen here):

| File | What it is |
|---|---|
| `<name>.revox` | Plain JSON: each fused cloud and mesh with its file, counts and the settings that made it; the scan settings; whether it was a global-marker scan |
| `pointclouds/*.ply`, `meshs/*.ply` | The fused clouds and meshes, up to five each |
| `raw_preview.ply` | The points as scanned, before fusion |
| `marker_framework.mkf` | The markers it saw (read by the app since K27, `server/src/cloud/markerfile.js`) |
| `param/*.bin` | The scanner's calibration, copied in: cameras, distortion, the pair's pose, the reprojection matrix, the colour camera, and a Metro file of 38 kB |
| `cache/frames.dataset` | The frames: a SQLite file under another header name, with tables for each frame's information, pose, markers and picture data, the optimised poses, the global markers and the camera parameters. 7 MB to 560 MB a scan; 11.8 GB over your 73 projects |
| `RevoMeasure/*.ply` | What was handed to Revo Measure |

## What is there today, and is reused

| Area | Today | Where |
|---|---|---|
| Scans in without a click | The Inbox folder, with `Clean/` and preset folders | `inbox.js` |
| Revo Scan's files | Fused PLY, ASC; marker files; marker blocks and the mat told from the part | `pointcloud.js`, `cloud/markerfile.js`, `cloud/clusters.js` |
| Cleaning a cloud | Strays, isolation, base, overlap, marker dots, smooth, simplify, as a list of steps that can be changed | `cloud/` (K1 to K40) |
| Cloud to mesh | Closed or open, holes classed and filled, Mesh Doctor's list | `cloud/meshing.js`, engine |
| Several scans | Aligned by shape, picked pairs or markers; merged | `cloud/register.js`, `align.js`, `merge.js` |
| A scanner's scale error | A printed part scanned and measured, a scale kept per scanner | `calibration.js` (B2) |
| Advice on a poor scan | Noisy faces, sides not seen, in plain words | `scanadvice.js` (B5) |
| Scan to part | The pipeline, with or without an AI model | `pipeline.js`, `agent.js` |
| Inspection | A STEP beside the scan: fitted, coloured by deviation, pass or fail, a PDF | `inspect.js`, `inspection.js` (B3) |
| Measuring | Fits, constructions, dimensions, form and orientation tolerances, 3-2-1 alignment, sections, wall thickness | Banana Scan |
| The graphics card known | Each card's maker, name and memory, free memory, and "GPU, CPU or Auto" for local models | `hardware.js`, `localModels.js` |
| A helper program in the installer | llama-server, pinned by hash, started by the app | `scripts/fetch-llama.mjs`, `desktop/main.cjs` |

## What is missing

1. Any knowledge of a scan before it is exported: the app waits for a file.
2. A reader for Revo Scan's project folder and its frames.
3. Everything between a camera picture and a point: laser lines found,
   matched between the two cameras, triangulated; markers found and each
   frame placed by them; the frames fused.
4. A connection to the scanner, on any of the three ways, and its settings.
5. A live view while scanning, and the scanner's buttons, turntable and
   calibration.
6. Any use of the graphics card for the app's own sums: today it draws the
   view and runs a local AI model, and every cloud step is on the processor.
7. Of Revo Measure: four tolerance checks, slots, RPS and local alignment,
   deviation labels, a few report formats, and measuring plans that run on
   every new scan.

## The three routes

| | 1 · The bridge | 2 · Own fusion | 3 · Direct |
|---|---|---|---|
| Who drives the scanner | Revo Scan 6 | Revo Scan 6 | This app |
| What the app reads | `.revox`, PLY, `.mkf`: plain or already read | `frames.dataset` and `param/`: Revopoint's own containers | The scanner's cameras and control channel |
| What you get | Scan, then clean, mesh, model and inspect with no export and one click | Your own point distance, frames dropped, sureness per point, a second opinion on Revo's fusion | One program. Linux. Live advice while scanning |
| USB, Host, Client | All three, at once | All three | Each built here |
| Graphics card | Not needed | Speeds the fusion | Needed for the full 90 frames a second |
| Depends on | Nothing | Phase 0 (Y6), decision 1 | Phase 0, decisions 1 and 2 |
| Size | About two weeks | About a month, if the file is readable | Months; see phase 3 |
| Can it break | A Revo Scan update can move a file | An update can change the frames file | A firmware update can change the device |
| Windows, Linux | Windows (Revo Scan has no Linux) | Windows; frames copied over, anywhere | Both |

**Why not simply use Revopoint's libraries that are already installed.**
Because the licence grants install, use, display and run, and "all other
rights" need written consent; because they would have to be shipped to
clients or found on their disks; and because their interfaces are not
published and change with every release. They are never loaded, shipped or
taken apart here.

## How it fits in the app

- **A new place in the window, "Scan"**, before "What is it for?". With the
  bridge it shows the scanner's latest scans and a button that opens Revo
  Scan. With route 3 it is the scanning page itself.
- **Server code in `server/src/capture/`**: `revoproject.js` (the project
  folder read), `watch.js` (new scans noticed), later `frames.js` (route 2),
  `fuse.js`, and for route 3 `device.js` with one device interface and
  three carriers under it: `usb`, `host`, `client`. A fourth, `recorded`,
  plays back a saved session, so everything after the cameras is built and
  tested with no scanner on the desk.
- **A scan arrives as a cleanup job.** Whatever the route, the result is the
  `.s2cc` cloud the cleanup already works on, with its markers, its poses
  and the scanner's name. Nothing downstream changes.
- **The heavy sums and route 3's device work run in a helper program**,
  not in the service: CUDA cannot run in Node, and two cameras at up to 90
  frames a second do not belong there. It ships in the installer the way
  llama-server does, and talks to the service on a local pipe. Route 2 is
  its first user, for fusion; route 3 adds the cameras (next section).
- **Other scanners later.** The device interface names nothing of
  Revopoint's. A Creality or an Einstar would be another carrier; none is
  in this plan.

My own design choices here, not yours: a helper program for the device, the
`recorded` carrier, and scans arriving as cleanup jobs.

## The graphics card

Your instructions of 2 December: plan on GPU acceleration; focus on CUDA;
allow any maker's card if possible; you have only NVIDIA cards. So CUDA is
what is built, measured and promised, and each heavy step below is designed
for the card from the start.

| Work | On the card | Stays on the processor |
|---|---|---|
| Laser lines found in both pictures (Y28) | All of it: 2 pictures × up to 90 a second | |
| Lines matched, points worked out (Y29) | All of it, the last step in double precision | |
| Markers found and placed (Y30) | Finding the dots in the pictures | Placing the frame, solving the markers together |
| Frames fused, live and afterwards (Y19, Y31) | Binning points into cells, averaging, the count and scatter per cell | Writing the cloud |
| Full-field patterns read (Y32) | All of it | |
| Cleanup's slow steps (Y57) | Neighbour searches, normals, the fit of scan onto scan | The list of steps, the files |
| The cloud drawn while it grows (Y31) | As now, in the window | |
| A local AI model | As now (llama.cpp on Vulkan) | As now |

- **CUDA, in the helper program.** CUDA cannot run in the window or in the
  service, so the helper of the last section does the sums for every
  route: next to the cameras for route 3, and asked by the service over
  the local pipe for saved frames and clouds. One program, one set of
  kernels, Windows and Linux.
- **Our own kernels, so little to ship.** The installer carries NVIDIA's
  small CUDA runtime, which its licence lets programs pass on, and nothing
  else of NVIDIA's unless a step proves to need one of its libraries. Revo
  Scan's 2 GB is mostly neural-network libraries this plan does not use.
  The card's driver must be recent enough; the app says so in plain words
  when it is not.
- **Which NVIDIA cards.** Set in Y54: the CUDA version built against, the
  oldest card and driver it allows, and the memory a scan needs. The RTX
  50 series needs a recent CUDA, and recent CUDA has dropped the oldest
  cards, so there is a floor to choose.
- **A twin on the processor for every step**, giving the same answer
  within a stated tolerance. The helper built without CUDA is the twin. It
  is what the tests run, what a computer with no NVIDIA card falls back to
  (slower, at a lower frame rate, said plainly), and what proves the
  card's result.
- **Precision.** CUDA has double precision on the card, so nothing is
  given up: pictures are worked in single precision where a fraction of a
  pixel is all that is wanted, and positions in millimetres in double. The
  bar is that card and processor agree to 0.001 mm.
- **Memory shared with a local AI model.** Scanning and a local model both
  want the card. `hardware.js` already plans a model by the free memory;
  the same reading sets what scanning may take, and a model is not loaded
  while a live scan runs (Y56).
- **"GPU, CPU or Auto"**, the setting local models already have, covers the
  scanning sums too, with the card named and its use shown.
- **Other makers' cards, if possible.** Every step sits behind one
  interface with two fillings, CUDA and the processor. A third, for AMD
  and Intel cards, fits the same place (Y58). It is not promised: with no
  such card here it could be written but not tried, and an untried path
  that gives a part its dimensions is worse than a slow one. Until then
  those computers use the processor twin.

My own design choices here: our own kernels in place of NVIDIA's libraries,
a processor twin for every step, and holding the other makers' path back
until it can be tried.

## The items

Marked as in `ROADMAP.md`: level (**Simple**, **Engineer**, **Both**,
**You** for what only you can do), size (**S** a day or less, **M** a few
days, **L** a week or more, **XL** a month or more, **Engine** needs a
Banana Scan pull request first) and priority.

### Phase 0 · Find out, with the scanner connected

About a week. It ends in Y10, and nothing of phases 2 and 3 starts before.
There is no Y1: a letter to Revopoint was taken out on 2 December, and the
other items keep their numbers. Y54 to Y58 were added the same day, with
the graphics card.

- **Y2 · A lawyer's read · You · S · P1.** Three questions: reading your own
  projects' frames file; watching what your own scanner and Revo Scan say
  to each other in order to talk to the scanner yourself; and shipping the
  result to clients. The licence in Revo Scan's folder is under Chinese law,
  has no clause on taking the program apart, grants install, use, display
  and run only, and says the program checks the scanner's serial and works
  only with authorised scanners. The same lawyer as for the AGPL boundary.
- **Y3 · The scanner's own description · Engineer · S · P1.** With the cable
  in: every USB interface, each camera's picture formats, sizes and rates,
  the extension channels, the HID channel's report layout. Read with the
  system's own tools; nothing is sent to the scanner.
- **Y4 · The cameras opened as cameras · Engineer · S · P1.** What each one
  gives with no command sent: a picture or nothing, at what rate, and what
  the depth camera's frames hold (the two cameras side by side, stacked
  pictures, or depth already worked out). A few frames kept as samples.
- **Y5 · What Revo Scan writes, and when · Engineer · S · P1.** A scan in
  each mode (cross, parallel, single line, full-field, turntable; markers
  and global markers) with the project folder watched: when the frames file
  grows, when `.revox` changes, when a fused cloud lands. The bridge is
  built on this.
- **Y6 · The frames file · Engineer · M · P1 · needs decision 1.** On
  copies: what each table holds per frame and how large (a picture, laser
  points, a pose), whether the poses and calibration can be read as plain
  numbers, and whether the points of one frame placed by its pose land on
  Revo Scan's fused cloud. That last test is route 2's go or no-go.
- **Y7 · The three connections seen · Engineer · M · P1.** Cable, Host and
  Client in turn: how the PC finds the scanner (its address, how it
  announces itself), what the system's network tables show, how the mode
  and the network's name are changed. What travels inside the connection is
  looked at only after decision 1.
- **Y8 · The yardstick · Engineer · M · P1.** The Ultra's ball plate, the
  B2 calibration part and a gauge block scanned in Revo Scan 6, three times
  each: the figures Revo Scan itself reaches on this scanner, on this desk.
  Every later claim is measured against them.
- **Y9 · The lists checked against the programs · Engineer · S · P2.** Revo
  Scan 6.4.5 and Revo Measure Basic walked through with the scanner on, and
  both parity tables below corrected row by row.
- **Y54 · The card measured · Engineer · M · P1.** The CUDA toolkit
  installed here (a download from NVIDIA, with your go-ahead), then a trial
  of the line finding on Y4's sample frames on this computer's card:
  pictures a second, what it costs to bring a frame from the camera to the
  card, and the card's answer against the processor's. It fixes the CUDA
  version, the oldest card and driver allowed, what must be shipped, and
  whether 90 frames a second is in reach.
- **Y10 · Go or no-go · Both · S · P1.** One page: what the scanner gives,
  what the card manages, what the lawyer said, what routes 2 and 3 would
  cost now that it is known, and a recommendation.

### Phase 1 · The bridge

Needs nothing from phase 0 but Y5, and can start beside it.

- **Y11 · Revo Scan's projects watched · Both · M · P1.** The projects
  folder (found by itself, changeable in Settings) is watched. A newly
  fused cloud or mesh is offered in the window with its picture, name,
  point count and point distance: "Clean it", "Model it", "Inspect it".
  Read-only, always; a project is never written to.
- **Y12 · "Scan" starts Revo Scan · Simple · S · P1.** The button opens Revo
  Scan 6 (found where its installer registered it) and the app waits beside
  it. When a fusion lands the app comes forward with it. Set to "always",
  the scan goes straight on with no click.
- **Y13 · The scan's settings carried · Both · S · P1.** From `.revox`: the
  point distance into the cleanup's sizes, the marker diameter into marker
  removal, the mode, accuracy and surface type into the report, the
  scanner's serial onto its kept calibration (B2) and its last cleanup
  preset.
- **Y14 · A part scanned in pieces · Both · M · P1.** Several scans of one
  group become one pieces job, placed by their marker files or the global
  marker frame where there is one (K27), by shape where not.
- **Y15 · The raw scan, not only the fused one · Engineer · S · P2.**
  `raw_preview.ply` taken as the cloud to clean, for those who want this
  app's own overlap and marker handling in place of Revo's.
- **Y16 · Straight to inspection · Both · S · P2.** A STEP kept with a part
  name: each new scan of that name is inspected against it and the PDF
  written, with nothing clicked (the measuring plans of Y49 build on this).
- **Y17 · When Revo Scan changes · Engineer · S · P2.** The reader checks
  the project's version field and the fields it needs, and says plainly
  "this Revo Scan version writes a project this app does not know yet"
  rather than guessing. A test holds one saved project of each version
  seen.

### Phase 2 · Own fusion from Revo Scan's frames

Only if Y6 says the file is readable and decision 1 allows it.

- **Y18 · The frames reader · Engineer · M · P1.** Frames, poses, markers
  and calibration out of a project, from a copy or a read-only snapshot, in
  pieces so a 560 MB scan needs no 560 MB of memory.
- **Y55 · The sums on the card · Engineer · L · P1.** The helper program
  with its CUDA kernels and, built without CUDA, the processor twin; the
  service's side of the pipe in `server/src/capture/compute.js`; the card
  chosen through `hardware.js`; "GPU, CPU or Auto"; and a test that holds
  card and twin to the same answer. Built here because fusion is its first
  user; route 3 adds the cameras to the same program.
- **Y19 · Fusion at any point distance · Both · L · P1.** The frames placed
  by their poses and fused on the card at the distance asked, 0.05 mm
  upward, into the cleanup's cloud. Each point keeps how many frames saw
  it, from what angle, and how far they disagreed.
- **Y20 · Sureness shown and used · Both · M · P1.** The cloud coloured by
  that disagreement; the scan check and the inspection report say where the
  scan itself is unsure, in mm, instead of treating every point alike. The
  part's tolerance reading takes it into account.
- **Y21 · Frames edited · Engineer · M · P2.** A slider through the scan in
  time; a stretch of frames dropped (the moment the part was knocked); a
  region fused again finer. Revo Scan's Key Frames Edit, with the result
  still a list of steps.
- **Y22 · The poses checked · Engineer · L · P3.** The marker positions
  solved again over all frames and compared with Revo Scan's own: how far
  the two differ is a reading of the scan's trustworthiness.

### Phase 3 · Driving the scanner

Only after Y10 says go. In the order below, the first usable thing is a
laser cross scan on markers over the cable (Y23 to Y31).

*Connection*

- **Y23 · The device helper and the cable · Engineer · L · P1.** The helper
  program: scanner found when plugged in, opened, model, serial, firmware
  and last calibration date read, lost and found again without a restart.
  Windows and Linux.
- **Y24 · Host and Client · Both · L · P1.** The same over Wi-Fi: the
  scanner's own hotspot, and the scanner on your network, found by itself
  or by a typed address. The network's name, password, region and mode set
  from the app. A warning in Host that the PC has no internet meanwhile;
  frame rate and lost frames shown, since Wi-Fi drops them.
- **Y56 · The card shared · Both · S · P1.** What a live scan may take of
  the card's memory, read from what is free; a local AI model held back
  while scanning and loaded again after; a plain word when the card is too
  small, its driver too old, or not NVIDIA's, and the processor takes over.
- **Y25 · If the scanner asks who is calling · Engineer · S · P1.** Revo
  Scan's licence says the program verifies the scanner. If the scanner in
  turn needs an answer from Revopoint's program before it works, the app
  does not forge one: route 3 stops there.

*From pictures to points*

- **Y26 · Previews and exposure · Both · M · P1.** The depth cameras and the
  colour camera live; exposure automatic or by hand, laser brightness,
  gain, white balance; the distance bar (200 to 400 mm, green in the
  middle).
- **Y27 · The calibration read and checked · Engineer · M · P1.** The
  factory calibration taken from the scanner, the warm-up timed, the
  temperature watched, and an accuracy check on the board that says pass
  or fail in mm. Recalibrating (two cameras, light planes) stays in Revo
  Scan until Y38.
- **Y28 · Laser lines found · Engineer · L · P1.** Each line's centre in
  each camera to a fraction of a pixel, on the graphics card (Y55), at the
  scanner's full rate, on shiny and dark surfaces alike.
- **Y29 · Lines matched and measured · Engineer · XL · P1.** Which line in
  the left picture is which in the right: 34 crossing, 15 parallel, or one;
  then each point in space from the two. This is the heart of it and the
  least certain item in the plan.
- **Y30 · Markers and where the scanner is · Engineer · XL · P1.** The
  dots found in both cameras, placed in space, and each frame placed by
  them: on the fly, or against global markers scanned first (the two-step
  scan), with the markers solved together at the end. Counters per frame
  and in all, each marker coloured by how well it is seen, the list saved
  and read as `.mkf` and PLY.
- **Y31 · The cloud growing live · Both · L · P1.** Points drawn as they
  are scanned, coloured by coverage; the target point distance changed
  while scanning; lost and found again; pause, resume, undo and redo of a
  stretch; single shots; finish, and resume after finishing.

*The rest of Revo Scan's scanning*

- **Y32 · Full-field scanning · Both · XL · P2.** The 62-line structured
  light, continuous or single shot, placed by the part's shape where there
  are no markers.
- **Y33 · The turntable · Both · L · P2.** The two-axis table over
  Bluetooth: speed, tilt, step, direction, turns; a scan that runs itself
  round the part; several exposures per stop on shiny parts (the Ultra's
  HDR).
- **Y34 · The scanner's buttons · Simple · S · P2.** Start and pause on the
  back, plus and minus for the line type.
- **Y35 · Accuracy and surface settings · Both · M · P2.** High accuracy
  and high speed; normal, black, shiny metal: each a set of exposure and
  line-finding numbers found by trial on Y8's parts.
- **Y36 · Base and range while scanning · Both · S · P2.** The table plane
  left out as it is scanned and the depth range clipped, with the
  cleanup's own base finding (K8).
- **Y37 · Colour · Both · M · P3.** The colour camera's picture onto the
  points. Texture maps stay out.
- **Y38 · Calibrating here · Engineer · XL · P3.** The board's code read,
  the two cameras and the light planes calibrated in five poses each, and
  the ball plate check with its report. Until then: calibrate in Revo Scan,
  and the app reads the result.
- **Y39 · Scan settings kept · Both · S · P2.** Mode, exposure, distances
  and the cleanup preset saved under a name, per scanner, as Revo Scan's
  templates.
- **Y40 · Firmware · Both · S · P1.** The version shown, and a note when
  Revopoint has a newer one. This app never writes firmware; updating stays
  with Revo Scan.

### Phase 4 · One flow

- **Y41 · From scanner to part in Simple · Simple · M · P1.** One button:
  scan (in Revo Scan, or here), and the app cleans, meshes and models or
  inspects by the choices already made, asking at most one question.
- **Y42 · Advice before the scanner is put down · Both · M · P2.** While the
  cloud grows (route 3) or as each scan lands (the bridge): "the underside
  has not been seen", "this face reads noisy: shiny? try the spray", "these
  holes are deeper than the cross lines reach: single line". B5's advice,
  moved to where it can still be acted on.
- **Y57 · The cleanup on the card · Engineer · L · P2.** The cleanup's
  slowest steps moved onto Y55's layer where measuring shows a gain:
  neighbour searches (strays, overlap, smoothing), normals, and the fit of
  one scan onto another, asked of the helper over the pipe. Each keeps its
  processor twin and its figures in `CLEANUP.md` must not move.
- **Y58 · Other makers' cards · Engineer · L · P3 · needs a card to try
  on.** The same steps for AMD and Intel cards, as a third filling of
  Y55's interface (through Vulkan or WebGPU compute; chosen then). Started
  only when such a card is at hand to measure on, yours or a client's, and
  held to the processor twin by the same test.
- **Y43 · For an outside agent · Agent · S · P3.** `scan2cad_scans` and
  `scan2cad_scan` beside the other MCP tools: list what the scanner has
  made, start a turntable scan and wait for it. Forum users ask for this
  for robot arms.
- **Y44 · A phone as a second screen · Simple · M · P3 · needs decision 5.**
  What Revo Mirror does. The service listens on this computer only, on
  purpose; opening it to the network is a security decision first.

### Phase 5 · Measuring, against Revo Measure

Needs no scanner and none of the above. Most items are Banana Scan pull
requests, made under its own rules.

- **Y45 · The four missing tolerances · Engineer · Engine · P1.**
  Straightness, true position, circular run-out and total run-out, beside
  the eight the engine has.
- **Y46 · Slots · Engineer · Engine · P2.** A slot fitted as one feature,
  with its length, width and centre.
- **Y47 · RPS and local alignment · Engineer · Engine · P1.** Alignment on
  reference points, circles and spheres with a direction and a weight
  each, and a best fit on chosen features only; alignment onto a
  coordinate system made by hand. The engine has best fit, picked pairs and
  3-2-1.
- **Y48 · Deviation at named points · Both · M · P1.** A label by a click,
  by typed coordinates, or from a CSV list of points, each with nominal,
  actual and deviation; and the deviation of chosen CAD faces alone with
  their own tolerance.
- **Y49 · Measuring plans · Both · L · P1.** What was measured on one part
  saved as a plan and run on every next scan of it: from a folder, from the
  Inbox, or as each scan lands from the scanner (Y11), with a stop after a
  count or a time, a history, and what to do with a part that fails. With
  the bridge this is scanner to report with nothing clicked.
- **Y50 · Features read off the CAD part · Both · M · P2.** Every plane,
  cylinder, cone, sphere, circle and slot of the STEP offered as a nominal
  feature at once, each measured on the scan.
- **Y51 · Sections measured in 2D · Engineer · M · P2.** On a cut: the
  distances, angle, arc and corner radius, diameter and thickness Revo
  Measure lists, and the scan's outline laid over the CAD part's. Checked
  first against what the engine's 2D sheet already does.
- **Y52 · Reports as CSV and JSON · Both · S · P2.** Beside the PDF, with
  the project, part and inspector in the header.
- **Y53 · Units · Both · S · P3.** cm, m and feet beside mm and inches.

## Parity with Revo Scan 6.4.5: scanning

Post-processing is in `CLEANUP.md`'s table and is not repeated. "Revo" means
Revo Scan does it and the bridge inherits it.

| Revo Scan 6 | Bridge | Direct |
|---|---|---|
| USB connection | Revo | Y23 |
| Wi-Fi Host and Client, name, password, region | Revo | Y24 |
| Scanner information, firmware notice | Revo | Y23, Y40 |
| Firmware update | Revo | Out, on purpose |
| Warm-up, accuracy check | Revo | Y27 |
| Calibration: two cameras, light planes | Revo | Y38 |
| Ball plate measurement (Ultra) | Revo | Y38 |
| Laser cross, parallel, single line | Revo | Y28, Y29 |
| Full-field, continuous and single shot | Revo | Y32 |
| Turntable auto scan, HDR | Revo | Y33 |
| Marker, global marker tracking | Revo | Y30 |
| Feature tracking (full-field) | Revo | Y32 |
| Accuracy and object type | Revo | Y35 |
| Target point distance, changed live | Revo | Y31 |
| Marker diameter 6 mm, 3 mm | Revo; carried by Y13 | Y30 |
| Scanning distance sliders | Revo | Y36 |
| Depth and colour exposure, laser brightness, white balance, zoom | Revo | Y26 |
| Depth, colour and 3D previews; distance bar | Revo | Y26, Y31 |
| Start, pause, single shot, finish, resume, undo, redo | Revo | Y31 |
| Coverage colours, marker counters and quality | Revo | Y30, Y31 |
| Real-time fusion on global markers | Revo | Y31 |
| Base removal while scanning | Revo | Y36 |
| Scanner buttons | Revo | Y34 |
| Graphics card: NVIDIA only for laser modes; CPU or GPU compute mode | Revo | NVIDIA by CUDA, Y55, Y56; other makers' if possible, Y58 |
| Templates | Revo; carried by Y13 | Y39 |
| Key frames edit, raw data edit | Revo | Y21 (route 2) |
| Fusion: point distance, fast or high quality | Revo | Y19 (route 2) |
| Colour scanning | Revo; point colour kept (K2) | Y37 |
| Texture, texture capture, 3DGS | Revo | Out |
| Revo Mirror on a phone | Revo | Y44 |
| Open in Revo Measure, Revo Design | This app instead: Y11, Y16 | Same |
| Large turntable, IMU calibration, colour tracking | Revo | Out: other scanners' |

**Beyond it**: a scan taken over with no export; sureness per point (Y20);
measuring plans run on every scan (Y49); advice while scanning (Y42);
frames dropped and fused again as steps (Y21); the cleanup on the card
too (Y57); Linux (route 3); an agent that can start a scan (Y43).

## Parity with Revo Measure 2026.0.3

"Have" means in the app or its engine today.

| Revo Measure | Here |
|---|---|
| Clouds in: PLY, PTS, XYZ, ASC, TXT, CSV with column templates | Have, CSV by Y48's reader |
| Meshes in: STL, OBJ, PLY, 3MF | Have |
| CAD in: STEP | Have |
| CAD in: IGES | On hold with IGES out, by your decision of 17 November |
| CAD in: Parasolid, ACIS, JT, SolidWorks, Inventor, CATIA, NX, Creo, Solid Edge | Out: each needs a bought reader |
| One-click hand-over from Revo Scan | Y11 |
| Units mm, cm, m, in, ft | Have mm, cm, m, in; Y53 |
| Alignment: automatic best fit, picked pairs, by hand | Have |
| Alignment: 3-2-1, datums | Have |
| Alignment: RPS, local, onto a made coordinate system | Y47 |
| Features: point, line, plane, circle, cylinder, sphere, cone | Have, and torus |
| Feature: slot | Y46 |
| Fit from a brushed, boxed or lassoed selection; by picked points; typed | Have |
| Features from the CAD part, all at once | Y50 |
| Constructions: intersections, bisector, axis, mid-plane, cut circles | Have most; checked in Y9 |
| Distances and angles between features, with nominal and tolerance | Have |
| Volume | Have |
| Flatness, circularity, cylindricity, parallelism, perpendicularity, angularity, coaxiality | Have, and sphericity |
| Straightness, true position, circular and total run-out | Y45 |
| Datums A to Z | Checked in Y9 |
| Deviation colour map, scale and tolerance bands | Have |
| Deviation of chosen faces; labels at points, from a CSV | Y48 |
| Sections by plane, line, axis | Have |
| 2D dimensions on a section; reference outline laid over | Y51 |
| Wall thickness | Have (Revo Measure has none) |
| Report as PDF | Have |
| Report as CSV, JSON; header fields | Y52 |
| Templates run on a folder, with live watching | Y49 |
| 12 languages | Have 9 |
| Evaluated by PTB | Not here; see below |

## Not in this plan

- **Asking Revopoint for access or permission**, by your decision of
  2 December. Their paid SDK does not cover this scanner in any case.
- **Anything of Revopoint's taken apart, loaded or shipped**; its scrambled
  parameter table read; the scanner's firmware written; getting into the
  scanner's own system by any side door.
- **Certified measuring.** Revopoint had Revo Measure's algorithms
  evaluated by PTB. This app's are measured on its own bench. A shop that
  must show certified software needs to know that.
- Texture maps, 3D Gaussian splats, phone apps, other makers' scanners,
  CAD formats that need a bought reader.
- Licensing, signing, updates, IGES and the Mac build: on hold as before.
  The bridge would work on a Mac build unchanged; route 3 is planned for
  Windows and Linux.

## How it is tested

- **Without a scanner.** The bridge on saved projects (copies of the 73,
  without their frames, are in `testdata/revo`, outside the repository)
  and on a small made-up project that is in it; route 2 on copies of the
  frames files. Route 3 on the `recorded` carrier: sessions
  saved in phase 0 played back, and made-up camera pictures of the bench
  parts, drawn through the real calibration, where the true surface is
  known to the micrometre.
- **With the scanner.** Y8's three objects, each time route 2 or 3 claims
  something: ball-centre distance on the plate, the calibration part's six
  lengths, the gauge block's length and flatness.
- **Against Revo Scan on the same frames.** Route 2 fuses exactly what Revo
  Scan fused, so the two clouds can be laid over each other; route 3 scans
  the same part on the same markers. The bar is decision 3.
- **Card against processor.** The tests run the processor twin, so they
  need no card and stay as light as now. One further test, run on this
  computer's NVIDIA card, holds each CUDA step to its twin within
  0.001 mm; it is run before any release that touches Y55's layer. No
  other maker's card is tested, so none is claimed.
- **The reference bench must not score lower** for parts that came through
  any of this than for the same scan dropped as a file.
- Tests one file at a time and light on the processor, as now.

## The order

1. **Now, side by side:** phase 0 with the scanner connected and the bridge
   (phase 1). Phase 5 can start the same day; it shares nothing with the
   rest.
2. **Y10**, the go or no-go.
3. **Phase 2** if the frames file is readable, beginning with the card's
   layer (Y55). It also gives route 3 its test data and its yardstick, so
   it comes first even if route 3 is a go.
4. **Phase 3**, cable first, the laser cross first, then Wi-Fi, then the
   other modes.
5. **Phase 4** alongside: Y41 as soon as the bridge works.

## Decisions for you

1. **May phase 0 look inside?** Reading the frames file on copies (Y6),
   and recording what the scanner and Revo Scan exchange on this computer
   (cable and Wi-Fi). Phase 0 up to there needs neither. I would do both
   for your own use now, and ship nothing built on them to a client before
   the lawyer has read it (Y2).
2. **Route 3 with no word from Revopoint.** Revopoint is not asked. Stop
   at route 2, or go on with route 3 on what phase 0 found, for your own
   use, with clients waiting on the lawyer. Not needed before Y10.
3. **The bar for our own points.** Proposed: on Y8's objects, no worse than
   1.5 times Revo Scan's own error, and inside the app's ±0.1 mm. Until a
   route meets it, its scans are marked "trial" in the report.
4. **Phase 5 now?** It is Banana Scan work mostly, in its own repository.
   It could run as its own session beside this.
5. **A phone as a second screen (Y44)?** It means the service answering on
   the network. I would leave it out until asked for.
6. **Linux.** Route 3 is the only way to scan on Linux. Is that worth
   carrying from the start (Y23 on both), or Windows first?
7. **The name.** "Scan" is used here for the new place in the window.
8. **Which cards. Decided, 2 December:** CUDA first, on NVIDIA cards, which
   are what you have; other makers' cards if possible (Y58), not promised.

## Sources

- Revopoint, the scanner:
  [MetroY Ultra](https://www.revopoint3d.com/pages/metroy-ultra-metrology-solution),
  [MetroY series manual](https://revopedia.revopoint3d.com/en/MetroYSeries/Usermanual),
  [MetroY Ultra support](https://www.revopoint3d.com/pages/support-metroy-ultra),
  [connection faults](https://revopedia.revopoint3d.com/en/FAQ/3ConnectionIssues),
  [accessories](https://revopedia.revopoint3d.com/en/FAQ/3UsingAccessories)
- Revopoint, the programs:
  [Revo Scan 6 manual](https://revopedia.revopoint3d.com/en/Revoscan/Revoscan6usermanual),
  [Revo Scan 6 and its update notes](https://www.revopoint3d.com/pages/revo-scan-6),
  [6.4.5 announcement](https://forum.revopoint3d.com/t/windows-revo-scan-6-v6-4-5-is-now-available/44455),
  [system requirements](https://revopedia.revopoint3d.com/en/Revoscan/SystemRequirements),
  [file formats](https://revopedia.revopoint3d.com/en/FileFormat),
  [Revo Metro manual](https://revopedia.revopoint3d.com/en/Revometro/Usermanual),
  [Revo Mirror manual](https://revopedia.revopoint3d.com/en/RevoMirror/Usermanual)
- Revo Measure:
  [manual](https://revopedia.revopoint3d.com/en/RevoMeasure/usermanual),
  [product page and comparison](https://www.revopoint3d.com/pages/revo-measure),
  [Basic](https://www.revopoint3d.com/pages/revo-measure-basic),
  [2026.0.1 announcement](https://forum.revopoint3d.com/t/revo-measure-v2026-0-1-is-officially-available-online/43284),
  [FAQ](https://revopedia.revopoint3d.com/en/FAQ/RevoMeasure),
  [users' first quirks](https://forum.revopoint3d.com/t/software-quirks-and-issues/41756)
- Access for others:
  [3D Scanner SDK authorisation](https://www.revopoint3d.com/products/3d-scanner-sdk-authorization-service),
  [MetroX SDK asked](https://forum.revopoint3d.com/t/metrox-scanner-sdk/42555),
  [API for a robot arm asked](https://forum.revopoint3d.com/t/api-access-to-revo-scan-metrox-for-robot-arm/42861),
  [the SDK thread](https://forum.revopoint3d.com/t/is-there-any-sdk-or-api/2410/36),
  [Revopoint's 3DViewer](https://github.com/Revopoint/3DViewer),
  [user agreement](https://www.revopoint3d.com/pages/user-agreement),
  [raw files not readable elsewhere](https://forum.revopoint3d.com/t/trackit-raw-files-access/43099)
- Wi-Fi as users find it:
  [to a router](https://forum.revopoint3d.com/t/metroy-pro-wireless-connection-to-router/41152),
  [network mode](https://forum.revopoint3d.com/t/network-mode-for-metro-y-pro/41772)
- Other people's notes on sibling scanners (not tried here, none on a Metro):
  [All3DScan](https://github.com/BR1ZB3AR/All3DScan),
  [INSPIRE 2](https://github.com/vybesforge/revopointinspire2-forge),
  [MINI on Linux](https://github.com/bcrute/revoscan-linux),
  [MINI over Wi-Fi](https://github.com/HazenBabcock/revopoint-python),
  [POP 2 inside](https://github.com/frostworx/revopoint-pop2-linux-info),
  [Revo Scan 5's frames](http://c0de517e.blogspot.com/2023/09/notes-reversing-revopoint-scanner.html)
- Others' SDKs, for comparison:
  [Artec Scanning SDK](https://docs.artec3d.com/sdk/2.0),
  [Scantech](https://www.3d-scantech.com/faqs/)
