<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Scan2CAD Local: scanning in the app, the plan

**What comes next, across every plan,** is in `FEATURES.md` under "The order now (24 December 2026)"; it goes before the order in this file.

Written 2 December 2026, on the branch `revopoint-capture`, in `dev` since. A plan for one
goal: the Revopoint MetroY Ultra connected to this app, by cable or by Wi-Fi,
and the whole way from scanner to CAD part and inspection report in one
window, with what Revo Scan 6 and Revo Measure do matched along the way.
It began as the list, the order and the questions. Built since: the bridge and
our own fusion (phases 1 and 2) but for a few items, most of phase 5, and of
phase 3 the parts tried on 3 December before it was set aside. An item with no
word on it is not built.

**The priority changed on 6 December 2026.** The focus is now what comes
after the scan: cleaning, aligning and meshing what any maker's scanning
program saved, every format, every tool those programs have, and a strong
one-press conversion. Driving the scanner from the app is set aside. The
order is under ["The order now"](#the-order-now-6-december-2026-any-scanners-captures).

What the work must do, as numbered requirements with how each is shown to
be met, is in `docs/capture-requirements.md` (REQ-1 to REQ-120).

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
     sure each point is. The frames file was found readable on 2 December
     (Y6).
  3. **Direct.** The app drives the scanner: connect, preview, laser modes,
     markers, live cloud, turntable. The largest thing this app has taken
     on. Revopoint's own version of it is some forty libraries.
- **What comes next is in `FEATURES.md`,** and for this plan's own part under
  "The order now" (6 December): eight steps,
  from every maker's files and projects coming in, through every tool by
  hand, to a one-press conversion measured on real scans. The ten steps of
  3 December for driving the scanner ("Next, in order") are set aside.
- **The gate has become a record.** Phase 0 was to end in a written go or
  no-go. On 3 December you said the scanner is to work here in full, so
  route 3 goes on for your own use, and Y10 is written as the record of what
  was measured. The one step that could still stop the laser modes is tried
  third (Y106): our own points from the cameras' pictures.
- **Added up, it is a year's work for one person**, at the least: some 54
  weeks for the first-priority items, 33 of them in driving the scanner. The
  bridge, the accuracy check and the turntable are about six of those weeks,
  and are useful without the rest. In money the decided spend is under $200,
  and phase 0 asks about eight hours of you at the scanner.
- **The graphics card does the heavy work, on NVIDIA's CUDA**: finding the
  laser lines, placing the markers, fusing the frames. Every step has a
  slower twin on the processor, so a computer with no NVIDIA card still
  works. AMD cards are needed too (your word of 3 December) and come next to
  NVIDIA's. They are tried on your Steam Deck, whose AMD chip has its
  graphics built in, under Linux. Intel cards only if it can be done.
- **Scanning straight into the app is needed, for Linux and AMD cards.**
  Revo Scan runs only on Windows and its laser modes want an NVIDIA card,
  so route 3 is the only way to scan with this scanner on Linux, or at full
  speed with an AMD card. It is built for Windows and Linux together from
  its first item.
- **The scanner's stated accuracy is the bar, and it has to be shown.**
  0.015 mm a frame, 0.015 + 0.04 mm × L over a volume. No route's scans
  count as more than a trial until they measure to that on reference
  objects of known size, and no worse than Revo Scan on the same scanner
  the same day. You have the standard edition and will make two calibration
  bars; the plan says how to make them and how their lengths get known. The
  app gets its own accuracy check with a dated report, its own
  calibration, and a correction from a reference object, the first and
  last of them working from the first day with the bridge.
- **Tracking comes first in route 3, and it mends itself.** The commonest
  complaints about every handheld scanner's program are a scan that loses
  its place, takes up again in the wrong one, and cannot be undone. Here a
  frame that cannot be placed is never put in the cloud; the scanner finds
  itself anywhere on what is already scanned, not only where it was lost;
  and misplaced frames are found and put right afterwards. It is built and
  measured on a bench of deliberately bad scans before anything else of
  route 3.
- **Features wanted elsewhere are in**: a look through the other makers'
  scanning programs and their users' forums added twelve items, from
  nothing lost in a crash to scanning against the CAD part.
- **All three connections**: cable, the scanner's own hotspot (Host), and
  the scanner as a device on your network (Client). The bridge has them
  from the first day, since Revo Scan makes the connection. Route 3 builds
  them itself.
- **The turntable too.** Revopoint's two-axis turntable talks to the computer
  over Bluetooth, apart from the scanner. Its users have published how it is
  driven. By your decision of 2 December the app drives it with code of our
  own and matches what Revo Scan and those users' tools do with it, early and
  even while Revo Scan does the scanning (Y100 to Y103, the turntable's parity
  table).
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
- **The turntable, read up on later the same day**: Revopoint's pages and
  forum, and a public project by users that drives the table from a web page.
  Its commands were read as notes; none of its code is used. This computer's
  Bluetooth was looked at: an Intel radio that works, and no turntable by name
  among the devices Windows remembers.
- **The app as it stands on `dev`** (6e082bb), and the pinned Banana Scan's
  tool list.

**Limits, plainly.**

- The scanner was not connected while this was written. Everything about
  how it talks is either Windows' memory of it or a sibling model's notes,
  and is marked so below.
- The turntable was not switched on either. Which of its two versions yours
  is, and whether its users' notes hold for it, is Y100.
- Revo Scan 6 and Revo Measure were read about and their folders looked at;
  neither was driven. The Revo Scan 6 manual is one text for every scanner,
  and Metro support in it is two weeks old (6.4.5, 18 November), so some
  Metro detail comes from the Revo Metro manual.
- The sizes are guesses for work nobody has published doing: reading a
  34-line laser cross in two cameras to a few hundredths of a millimetre.
- There are only NVIDIA cards to try on: here an RTX 5070 Ti with 16 GB,
  driver 617.14. What a smaller NVIDIA card manages is an estimate until
  one is tried. For AMD there is your Steam Deck (said 3 December), not
  yet tried: a small AMD chip with its graphics built in, so it shows
  whether the AMD path is right, not how fast a desktop AMD card is.
  Nothing can be claimed for an Intel card.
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
| Turntable | Two axes: 35 to 90 s a turn, tilt ±30°, step angle, direction. It talks to the computer, not to the scanner, over Bluetooth only (Low Energy, by users' notes), and serves one program at a time. Two versions exist, the newer with dots on its top. By users' notes: a plain serial channel carrying short text commands (turn by an angle, turn on, speed, zero, stop, ask the angle; tilt likewise) | Manuals; Revopoint's forum; a users' project. **Not tried on yours** |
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

As of 2 December, before the work. Since then 1, 2 and 6 are built, 7 but for
what a check does not have of Y45 and Y47, and 3 to 5 in part,
set aside on 6 December.

1. Any knowledge of a scan before it is exported: the app waits for a file.
2. A reader for Revo Scan's project folder and its frames.
3. Everything between a camera picture and a point: laser lines found,
   matched between the two cameras, triangulated; markers found and each
   frame placed by them; the frames fused.
4. A connection to the scanner, on any of the three ways, and its settings;
   and one to the turntable.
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
| The turntable | Revo Scan drives it; or this app does, while Revo Scan scans (Y101, Y102) | As the bridge | This app (Y101, Y33) |
| Graphics card | Not needed | Speeds the fusion | Needed for the full 90 frames a second: NVIDIA's or AMD's (Y58) |
| Depends on | Nothing | Y6, done: the file is readable | Phase 0, decision 2 |
| Size | About two weeks | About a month, if the file is readable | Months; see phase 3 |
| Can it break | A Revo Scan update can move a file | An update can change the frames file | A firmware update can change the device |
| Windows, Linux | Windows (Revo Scan has no Linux) | Windows; frames copied over, anywhere | Both, from the start |

**Direct scanning is needed, for Linux and AMD cards** (your word of 3
December: "this is needed to be planned because there is no native support
for Linux or amd"). Revo Scan runs only on Windows, and Revopoint's pages
say its laser modes use an NVIDIA card and not an AMD one. So route 3 is the
only way this scanner can be used on Linux, or at full speed on a computer
with an AMD card. Decision 6 is answered: route 3 is built and tested on
Windows and Linux together from its first item (Y23), not Windows first.
AMD cards are first priority (Y58). Two things do not change, and say so
plainly. Route 3 still starts only after Y10 says go. And it stops if the
scanner wants an answer only Revopoint's program can give (Y25). If either
stops it, this app cannot scan on Linux. The bridge and route 2 still need
Revo Scan on Windows to scan, though route 2's fusion and everything after
it run on Linux and on AMD computers from the frames copied over.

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
- **The turntable has an interface of its own**, beside the scanner's:
  `turntable.js` in the same folder for its state and its programme, and the
  Bluetooth link itself in the app's window, which can talk Bluetooth with
  nothing added to the installer (the users' controller is a web page doing
  the same). A pretend table stands in for tests. If a stop has to be timed to
  the frame, the helper takes the link over in route 3; Y100 settles it.
- **Every new text in the app's nine languages**; the activity log stays
  English, as now.
- **Other scanners later.** The device interface names nothing of
  Revopoint's. A Creality or an Einstar would be another carrier; none is
  in this plan.

My own design choices here, not yours: a helper program for the device, the
`recorded` carrier, scans arriving as cleanup jobs, and the turntable's link
in the window.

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
- **Our own kernels, so little to ship.** The installer carries nothing of
  NVIDIA's: its small CUDA runtime may be passed on, but not under the app's
  open-source licence (found 24 December, Y55), so the helper asks the
  card's driver directly. Revo
  Scan's 2 GB is mostly neural-network libraries this plan does not use.
  The card's driver must be recent enough; the app says so in plain words
  when it is not.
- **Which NVIDIA cards.** Set in Y54: the CUDA version built against, the
  oldest card and driver it allows, and the memory a scan needs. The RTX
  50 series needs a recent CUDA, and recent CUDA has dropped the oldest
  cards, so there is a floor to choose.
- **A twin on the processor for every step**, giving the same answer
  within a stated tolerance. It is what the tests run, what a computer
  with no NVIDIA card falls back to (slower, at a lower frame rate, said
  plainly), and what proves the card's result. Changed 3 December, my
  choice: for work on saved frames the twin is the service's own code
  (fusion's is `Cells` in `fuse.js`), not the helper built without CUDA,
  so the tests run anywhere with nothing built. Route 3's live work, too
  heavy for the service, may still put its twin in the helper.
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
- **AMD cards, needed; Intel's if possible.** Every step sits behind one
  interface with two fillings, CUDA and the processor. A third, for AMD
  cards, fits the same place (Y58), first priority since 3 December, on
  Windows and Linux. Which way is chosen at Y58's start by trying both on
  an AMD card: HIP, AMD's language that takes our CUDA kernels with few
  changes, or Vulkan compute, which reaches every AMD card on both systems.
  It can be written here, but it is not claimed until it is measured on an
  AMD card against the processor twin, since an untried path that gives a
  part its dimensions is worse than a slow one. Until then AMD computers
  use the processor twin, and the app says so. Intel cards stay "if
  possible".
- **The AMD machine is your Steam Deck** (3 December). Its chip (AMD's
  "Van Gogh") has the processor and the graphics on one chip, sharing one
  16 GB memory, and it runs SteamOS, which is Linux. So it serves twice:
  Y58's AMD path, and route 3 on Linux (Y23). What it does and does not
  show:
  - Vulkan runs on it through SteamOS's own drivers; games use it every
    day. AMD's own list for HIP (ROCm) does not name its chip, so whether
    HIP runs there is the first thing tried. If it does not, the Deck
    settles the choice for Vulkan.
  - Its graphics are small beside a desktop card, so its figures check
    that the card's answers match the processor twin's (the 0.001 mm
    bar), and give the low end of speed. A desktop AMD card's speed is
    not claimed from them.
  - Memory is shared, so the scan's part of it is read from what is free,
    as Y56 does for a card.
  - It has one USB-C port. The scanner on its cable goes through your
    powered USB-C hub with a USB 3 port (you have one, 3 December); Y23
    reads the port's speed through it as on any computer. The scanner's
    Wi-Fi is the other way.
  - SteamOS keeps its system files read-only. The helper and the app run
    from your home folder (an AppImage, the Linux build's form), and
    nothing is installed into the system.
  - The AMD path on Windows is not tried on the Deck unless Windows is put
    on it, which is not asked for.

My own design choices here: our own kernels in place of NVIDIA's libraries,
a processor twin for every step, and holding the other makers' path back
until it can be tried.

## Accuracy: the scanner's figures matched, and shown

Your instruction of 2 December: make sure it can match the scanner's
stated accuracy, and have a way to calibrate accuracy.

**The figures to match** (Revopoint's, for the MetroY Ultra):

| | Stated | Checked here on |
|---|---|---|
| Accuracy of one frame | 0.015 mm | A precision ball and the board's flat, single shots |
| Precision of one frame (repeatability) | 0.01 mm | The same, thirty times |
| Over a volume | 0.015 + 0.04 mm × L (L in metres) | The bars' lengths: 0.021 mm allowed at 150 mm, 0.033 mm at 450 mm |
| Fused point distance | Down to 0.05 mm | Fine detail of a known size |

**What can and cannot be promised.** Nobody can promise beforehand that
our own reading of the pictures reaches Revopoint's figures; they are
the result of its calibration and its line finding. What the plan does
promise is that nothing is called accurate until it has measured so:

1. **Within the stated figure**, on reference objects whose size is
   known well enough (below).
2. **No worse than Revo Scan** on the same scanner, the same object, the
   same day, beyond what repeating the scan itself varies by.
3. **Until both hold**, a route's scans are marked "trial" in the window
   and on every report, and inspection verdicts from them say so.

**Where each route stands.**

- **The bridge.** The points are Revo Scan's, so the accuracy is the
  scanner's own. The app's duty is to lose none of it (Y89) and to be
  able to check and trim it (Y86, Y87).
- **Own fusion.** Revo Scan's poses and calibration, our averaging. It
  must come out no worse than Revo Scan's fused cloud of the same frames.
- **Direct.** Everything is ours. It starts from the scanner's own
  factory calibration (Y27), so Revopoint's calibration is inherited, not
  redone; our line finding, matching and tracking are held to an error
  budget (Y85) before the scanner is ever pointed at a part.

**Where error comes from**, and where each share is measured:

| Source | Measured |
|---|---|
| The calibration: cameras, their pose, the laser planes | Y27, Y38: residuals on the board |
| A laser line's centre in the picture | Y85: made-up pictures with the true surface known |
| Matching and working out the point | Y85 |
| A marker's centre, and the scanner's place from them | Y85, Y59 |
| Error piling up along a scan | Y64, on certified lengths |
| Fusion: averaging frames | Y19, against the frames themselves |
| Temperature: the scanner since calibration, and the part | Y88 |
| Our cleanup afterwards | Y89 |

**Calibrating accuracy: four ways, from light to full.**

- **Check** (Y86). Scan a certified object, get the error and pass or
  fail against the stated figure, with a dated report. Works on a scan
  from any route, so with the bridge on the first day.
- **Trim** (Y87). From the same scan, a small correction of length, per
  axis and over the volume, kept for that scanner and applied to its
  scans. What B2 does with a printed part and calipers, done with a
  certified object.
- **Temperature** (Y88). The scanner's temperature against the one it was
  calibrated at; the part's own expansion brought back to 20 °C.
- **Full calibration** (Y38). The board, the two cameras, the laser
  planes. Now first priority in route 3. The result is kept on this
  computer per scanner and never written into the scanner, so Revo Scan
  goes on working as before, and an earlier calibration can be gone back
  to.

**What it takes.** A figure of 0.015 mm can only be checked against an object
known several times better, to about 0.003 to 0.005 mm. You have the standard
edition: the calibration board, whose own values come with it, and no ball
plate. You will make two calibration bars (Y90): a ball on each end of a stiff
tube, 150 and 450 mm between the balls' centres, and it is that distance which
is measured.

**Why a ball bar works, and what it cannot do alone.**

- A ball's centre is found from thousands of points all round it, so it
  is known far better than any one point, and a coat of scanning spray
  does not move it. That is why makers and the standard use balls.
- A bar made here is stable, but its true length is not known, and calipers
  read only to about 0.02 mm. So the length has to come from somewhere, and
  how good the check is depends on where:

| How the bar's length is known | What it then proves |
|---|---|
| **1. By the scanner itself**, in Revo Scan, right after a fresh calibration that passed on the board | Change over time, and our routes against Revo Scan (rule 2). Not rule 1: the scanner cannot check itself |
| **2. Tied to a certified gauge block** with a ball held on each end face, scanned beside it, and the bar reading the same length in every position through the volume | Rule 1 to about 0.005 to 0.01 mm at 450 mm: the scale from the block, the evenness from the bar |
| **3. Measured once by a calibration lab** or on a measuring machine, with a certificate | Rule 1 in full |
| **4. Micrometers over the balls**: the length over both balls, less half of each ball's diameter. CNC Kitchen's way, done finer | Rule 1 to about 0.007 mm on the short bar and 0.013 mm on the long (my estimate), a third of what is allowed: enough for a clear pass or a clear fail, not for a near one. The two large micrometers cost more than the whole kit |

- So the bars serve rule 2 from the day they are made, with no outside help
  and inside your $200. For rule 1 there are three steps up, none inside it:
  micrometers over the balls; a certified gauge block of about 100 mm with a
  ball held on each end face, since a block's mirror faces cannot be scanned;
  or a lab measurement, the full one. Revopoint also sells its ball plate
  separately, with its values in a file; it covers 97 mm.
- B2's printed part read with calipers is good to about 0.02 mm and
  cannot check any of this.

**What is not known.** Revopoint does not say by which standard its
figures are measured, so the checks here follow the published method for
optical scanners (VDI/VDE 2634 part 3: sphere size and form, sphere
spacing, flatness), and "matched" means the three rules above, not a
certificate. On Revopoint's forum, owners report ball plate errors of
0.012 and 0.02 mm, and one a 0.3 mm error on a part that the plate did
not explain: a check on one short length is not the whole story.

## Tracking that holds, and mends itself

Your instruction of 2 December: really focus on making tracking work
smoothly and self-healing. Tracking is knowing, for every frame, where the
scanner was. On the laser modes it comes from the marker dots; in
full-field it can come from the part's shape.

**What goes wrong today**, from the makers' forums (Revopoint's above all;
threads at the end), and what this plan does about each:

| Today | Here | Item |
|---|---|---|
| Track is lost and the program keeps recording; the frames land in the fusion as a second, shifted part | A frame that cannot be placed never enters the cloud. It waits | Y61, Y62 |
| "Move back to a scanned area": only the spot where it was lost will do | It finds itself from any four markers it has seen before, anywhere on the part | Y60 |
| It takes up again in the wrong place and ruins the scan | A place is accepted only when more markers agree and the new points do not pass through surface already scanned | Y61 |
| No undo and no deleting of frames in laser mode; start again after 10,000 frames | Every frame is kept. Any stretch can be taken out, in any mode, at any time, and put back | Y31, Y63 |
| Misplaced frames are found by stepping through thousands by hand | Each frame is checked against the rest in the background; those that disagree are placed again or set aside, and shown | Y63 |
| Drift: back at the start, the end does not meet the beginning | The marker map is solved as a whole while it grows, and the cloud redrawn | Y64 |
| Marker dots in rows or look-alike groups are matched wrongly; rules of thumb differ (3, 4 or 5 a frame; 3 cm or 6 cm apart) | The layout is checked and the fault shown on the part: "these look alike: add one here" | Y66 |
| "Needs more markers" with many in view; loss that depends on the exposure | Markers are read at their own brightness, apart from the laser lines; each one's quality is shown | Y30, Y66 |
| Pausing to look, then resuming, loses the track | Resuming is the same finding-itself as after a loss | Y68 |
| Continuing a finished scan makes a separate model, or nothing | The same again: a finished scan is a map like any other | Y68 |
| Wi-Fi halves the frame rate and the track goes | Frames are placed by their time stamps, so a gap widens the search; it does not break it | Y65 |
| A fast move or leaving the working distance | The next place is predicted from the motion so far; said aloud before it is lost | Y65, Y76 |
| A marker creeps or the part slips on the turntable | A dot that no longer fits the rest is dropped and named; a slipped part becomes a new piece, joined by shape | Y67 |
| On a turntable, the still background confuses it | Only what turns with the table counts | Y70 |
| Flat, round or symmetric parts in full-field slide along themselves | The app knows when the shape does not hold the pose, and says where a marker is needed | Y69 |
| Turning the part over | A new piece in the same scan, joined by three shared markers or by shape | Y68 |

**How it works, in plain words.**

- **The marker map.** Every dot seen gets a place in space. Its
  neighbours' distances are its fingerprint: any four dots seen again
  give the scanner's place at once, in well under a millisecond, with
  nothing known beforehand. This is how star trackers find where a
  spacecraft points.
- **Three states, shown.** *Held* (placed with confidence), *unsure*
  (placed, but the checks disagree: frames wait) and *lost*. Frames go to
  the cloud only when held. The window shows the state, and for unsure
  and lost what would help.
- **Islands.** Frames that hold together among themselves but not yet to
  the rest (the other side of the part, before the two meet) form an
  island: drawn in another colour, kept, and joined the moment a frame
  sees both. Nothing has to be scanned twice.
- **Mending.** A background pass goes over every frame again as the map
  improves: its markers against the solved map, its points against the
  surface the other frames made. A frame that disagrees is placed again;
  if it still disagrees it is set aside and listed. Both are steps in the
  scan's list, so they can be looked at and undone.
- **Smooth in the hand.** The view follows a smoothed pose so it never
  jumps; the stored pose is not smoothed. The time from a picture taken
  to a point drawn is measured and kept short.
- **Honest.** When two places fit equally well (a symmetric layout), the
  app does not pick one. It waits and says what would settle it.

**The bar**, proposed (decision 9), measured on Y59's bench:

- No frame recorded while lost reaches the cloud, and no wrong place is
  accepted, in any bench scan.
- With four known markers back in view, held again within a quarter of a
  second, wherever on the part.
- Round a loop of a metre, the end meets the start within Y8's yardstick.
- From picture to point on the screen in under 50 ms on this computer's
  card; no visible jump of the view.
- Frames dropped at random up to half (as on poor Wi-Fi): still held.

**Before route 3: on Revo Scan's own scans.** The mending pass needs only
frames, poses and markers, which Revo Scan's frames file has (if Y6 finds
it readable). So it is built in phase 2 and first earns its keep on scans
Revo Scan got wrong (Y71).

My own design choices here: frames waiting, not dropped; islands; mending
as steps in the list; refusing to pick between equal fits.

## The items

Marked as in `ROADMAP.md`: level (**Simple**, **Engineer**, **Both**,
**You** for what only you can do), size (**S** a day or less, **M** a few
days, **L** a week or more, **XL** a month or more, **Engine** needs a
Banana Scan pull request first) and priority.

### Phase 0 · Find out, with the scanner connected

About six weeks at the scanner, by its items' sizes; the first draft said a
week, and added up it is more. It was to end in Y10 with nothing of phases 2
and 3 started before; since 3 December route 3 goes on beside it ("Next, in
order"), and Y10 is the record. Two things take longer still and are not waited for: the
lawyer's answer (Y2), and the bars (Y90), which have to be bought and made. Y8
is done on the board at once and again on the bars when they are ready, and
Y10 is written with whatever has come back, marked as such.

There is no Y1: a letter to Revopoint was taken out on 2 December, and the
other items keep their numbers. Added the same day: Y54 to Y58 with the
graphics card, Y59 to Y71 with tracking, Y72 to Y83 from other programs, Y84
to Y90 with accuracy, Y91 to Y99 from a look over the finished plan for what
it lacked, Y100 to Y106 from a second look, with the turntable, and Y107 from
a last one. Y108 to Y110 were added on 3 December, once the streams had been
read by hand and showed what reading them needs, and Y111 to Y114 that
evening, with the scanner's calibration read and the board's calibration
looked up.

- **Y2 · A lawyer's read · You · S · P1.** Four questions: reading your own
  projects' frames file; watching what your own scanner and Revo Scan say
  to each other in order to talk to the scanner yourself; driving the
  turntable on commands its users have published; and shipping the
  result to clients. The licence in Revo Scan's folder is under Chinese law,
  has no clause on taking the program apart, grants install, use, display
  and run only, and says the program checks the scanner's serial and works
  only with authorised scanners. The same lawyer as for the AGPL boundary.
- **Y3 · The scanner's own description · Engineer · S · P1 · done 3 December.** With the cable
  in: every USB interface, each camera's picture formats, sizes and rates,
  the extension channels, the HID channel's report layout. Read with the
  system's own tools; nothing is sent to the scanner.
  - **Found** (`docs/capture-usb.md`, read again with
    `scripts/capture-usb-probe.ps1` and `scripts/capture-usb-parse.mjs`):
    a USB 3.2 device at SuperSpeed, self-powered, on a Rockchip chip
    (vendor 0x2207), firmware 5.10, all on Windows' own drivers. Two UVC
    1.0 cameras: the depth camera gives YUY2 and 16-bit grey pictures
    stacked one, two or three high (up to 1600×3600) at 5 a second, the
    colour camera MJPEG 1600×1200 at 10; both carry the same vendor
    extension unit {c2211a6d-787e-3c4a-ac06-7e434b676f9a} of 14 controls.
    The HID channel is a plain 1 KB message each way, labelled a bar-code
    reader. Only the standard descriptor request Windows makes at plug-in
    was sent; no vendor request, no picture, no string (the serial).
- **Y4 · The cameras opened as cameras · Engineer · S · P1 · done 3 December.** What each one
  gives with no command sent: a picture or nothing, at what rate, and what the
  depth camera's frames hold (the two cameras side by side, stacked pictures,
  or depth already worked out). A few frames kept as samples. Also whether a
  second program can open a camera while Revo Scan has it, and whether
  Windows' camera privacy switch keeps a program from the pictures (Y104).
  - **Found** (`docs/capture-usb.md`, "Opened as cameras"; read again with
    `scripts/capture-camera-probe.ps1`; frames in `testdata/capture/y4`,
    outside git): the laser comes on as soon as the depth camera streams,
    with no command. The depth camera's types all hold 8-bit grey pictures,
    whatever their labels say. YUY2 is the stereo pair in the cross mode, the
    two line sets taking turns, at 29.5 frames a second (not the 5 it
    states). The Y16 types are evenly lit pairs with no lines, plus two empty
    pictures, at 2.6 to 4.2 a second. A change of type takes about 12 s.
    Parallel, single line, full-field and the colour camera do not come
    without a command, and neither do the buttons (pressed: nothing on HID,
    no change in the pictures) or the temperature and fan. Those wait for
    what Revo Scan sends, seen in Y7, and each mode is tried in turn once it
    is known (asked for 3 December: cross, parallel, full-field and colour,
    with the buttons and temperature/fan). A second program is refused
    while one streams. The privacy switches were on here and were left
    alone.
- **Y5 · What Revo Scan writes, and when · Engineer · S · P1.** A scan in
  each mode (cross, parallel, single line, full-field, turntable; markers
  and global markers) with the project folder watched: when the frames file
  grows, when `.revox` changes, when a fused cloud lands. The bridge is
  built on this.
- **Y6 · The frames file · Engineer · M · P1 · done 2 December.** On copies:
  what each table holds per frame and how large (a picture, laser points, a
  pose), whether the poses and calibration can be read as plain numbers, and
  whether the points of one frame placed by its pose land on Revo Scan's fused
  cloud. That last test is route 2's go or no-go.
  - **Found** (`docs/capture-frames-file.md`, the probe
    `scripts/capture-frames-probe.mjs`): plain SQLite under another name;
    poses as plain doubles, the camera model as plain floats. Laser frames are
    kept as points already worked out, full-field frames as depth; no camera
    pictures are kept. Frames placed by their poses land on Revo Scan's cloud
    a median 0.03 mm (laser) and 0.05 mm (full-size depth) from its surface.
    **Route 2 is a go** for those. Depth kept at half size does not agree
    frame with frame on its stored poses (0.18 to 0.47 mm), so that mode needs
    our own placing first.
- **Y7 · The three connections seen · Engineer · M · P1.** Cable, Host and
  Client in turn: how the PC finds the scanner (its address, how it
  announces itself), what the system's network tables show, how the mode
  and the network's name are changed. What travels inside the connection is
  looked at too, as decision 1 allows.
  - **Cable, headers seen (3 December)** with Windows' own USB tracing, no
    driver installed (`docs/capture-usb.md`, "What Revo Scan sends";
    `scripts/capture-usb-trace.ps1`, `scripts/capture-usb-trace-read.mjs`).
    Revo Scan never touches the extension unit and sends no vendor request:
    connecting, every mode change, colour, brightness and the buttons all go
    as 1 KB HID messages (it pulls some 97 KB on connecting, then polls about
    once a second). Windows keeps no bytes, so what the messages say still
    needs a capture of the bytes (USBPcap, decided by you first: its last
    release, from 2020, has a kernel fix merged but not released, and one
    crash report on Windows 11). Host and Client not yet looked at.
  - **Cable, bytes (3 December)** with USBPcap, installed with your
    go-ahead (`scripts/capture-usb-pcap.ps1`, `capture-usb-pcap-read.mjs`;
    scanner only, never the keyboard): the messages are text commands to the
    scanner's Linux in a plain frame (`5a5a5a5a`, kind, length at byte 40,
    payload at 44). Revo Scan reads the calibration files from
    `/data/camparam/` (and `calibTemperature.json`), and runs
    `echo s <register> <value> > /dev/rk_preisp` for every setting: register
    `0x3001` is the pattern (7 cross, 11 parallel, 9 single line),
    `0xb08` the brightness; full-field sets 800×600 on both cameras. The
    scanner sends nothing unasked on HID, not even its buttons (each
    pressed 33 times, HID silent): **the buttons ride in the depth camera's
    frame header** (byte 8 the button as a Linux key code — start `0x72`,
    + `0x73`, M `0x9e`, − `0x8b`; byte 9 is 1 while held; bytes 12–15 the
    time of the press or release), readable with nothing sent. Live
    temperature not yet found. The one command sent from here, with your go-ahead
    (`0x483`, taken for a read), stops the picture stream; the camera
    opened again streams unharmed. The
    scanner keeps the last mode after Revo Scan closes (88.8 frames a
    second in parallel). Proposed lines before route 3 sends anything: only
    commands seen from Revo Scan, nothing written under `/data`, the
    activation file never touched.
  - **Commands still to find (3 December)**, listed in `docs/capture-usb.md`
    against the CloudClean MetroY notes. Their "direction" value is our
    frame-header byte 18, and their unmapped `05 05` codes are our
    "one-letter" commands. So `05 05` most likely sets a property and `06 05`
    reads one. Still unknown: the cold start-up, accuracy and speed, surface
    presets, HDR, auto exposure, tracking mode, firmware version, motion
    sensor, colour alone, full-field's format, Linux Y16 and Wi-Fi. One more
    Revo Scan session under USBPcap, started from the scanner switched off,
    covers all but Wi-Fi.
  - **The cold-start session (3 December, 18:00)**, in docs/capture-usb.md:
    - The firmware version is property 7, read as text (Y40).
    - The motion sensor never answers.
    - The USB speed reads `super-speed` (Y23).
    - Accuracy and speed send the same registers.
    - Dark matches their preset exactly; reflective differs in fill light.
    - Exposure goes as `0xb08`, gain and fill light, and auto exposure is
      worked out in Revo Scan.
    - The depth range is `0x707` alone (Y36).
    - Full-field's `0xa05` is 3 for shape and 1 for markers.
    - Colour is property 10 set 2, and property 116 is the white balance.
    - `0xb10 5 15 0 1 2 4` is confirmed.
    - Not seen: HDR, the blue calibration and the fan.
    - Never to be sent: the remount of the scanner's system as writable that
      Revo Scan does.
  - **Byte 18 confirmed (3 December, 18:20).** Each mode was set in Revo
    Scan, Revo Scan closed, and our own stream read with nothing sent. In
    cross the value alternates 0 and 1; parallel gives 4 and single line 2.
    So each frame names its own line family (Y29). Full-field could not be
    read at 1600×1200: opening it there puts the scanner back to its plain
    cross. Nor at YUY2 or Y16 800×600 (18:30): any type but the one Revo
    Scan set resets the scanner to its start-up state. Full-field's type is
    to be read from Revo Scan's UVC commit in a short USBPcap recording.
  - **Full-field read (18:34).** Revo Scan commits Y16 800×1800 (format 2,
    frame 3). Opened in that type, the stream ran at 7.8 frames a second
    with byte 18 at 0. Each frame is a 16-bit depth map made on the scanner
    (800×600, 0.01 mm, the frames file's form), then four 8-bit 800×600
    grey camera pictures. So Y32 starts from the scanner's own depth maps.
- **Y100 · The turntable seen · Engineer · S · P1.** With the table switched
  on and nothing sent to it: the name it announces over Bluetooth and the
  services it lists (what any Bluetooth scanning app shows), which of its two
  versions it is, whether Windows pairs it or a program connects to it
  directly, what Revo Scan shows and keeps about it, what happens when a
  second program asks for it, and whether the serial adapter Windows remembers
  on this computer (a CH340) has anything to do with it. Then, by decision 11:
  one harmless question put to it, its angle, and one turn of a degree, to see
  whether its users' notes hold for your table, and the limits it keeps
  itself: its speeds, its tilt, what it answers. If the notes do not hold,
  what Revo Scan sends it is watched, under decision 1. This item also settles
  where the Bluetooth link lives: the window or the helper.
- **Y8 · The yardstick · Engineer · M · P1.** The reference objects at
  hand (the board, the bars of Y90 once made, any gauge block) scanned in
  Revo Scan 6, five times each, in each laser mode: the figures Revo Scan
  itself reaches on this scanner, on this desk, and how much they vary
  from scan to scan. Every later claim is measured against them.
- **Y84 · What the figures mean · Engineer · S · P1.** The papers that
  came with the scanner: its certificate if any, the board's measured
  values and how good they are, and how Revopoint arrives at each stated
  figure.
- **Y90 · The calibration bars, made here · You · M · P1.** For you to make,
  from `docs/calibration-bar.md`: the drawing, the buying list, the making,
  the case, and the four ways their lengths get known.
  - Two bars, each with a white ceramic ball of 20 mm on each end of a
    carbon-fibre tube, 150 and 450 mm between centres: a short and a long
    length. Made as CNC Kitchen made his (looked up 2 December), to this
    plan's figures. The earlier single bar with three balls on posts stays at
    the end of the notes.
  - Each ball rests on the tube's own inner edge; epoxy only holds it there.
  - The bars lie on saddles on a flat plate of 420 × 300 mm that carries the
    dots. The plate is aluminium composite, not carbon fibre: the tube sets
    the length, the plate only holds the dots still for one scan.
  - Bars, plate and a rugged case come to under $200, your limit of 2
    December. That buys no micrometer and no certified matt sphere: the balls
    are polished white ceramic on trial, and the lengths are first given by
    the scanner itself.
  - The balls' reflections are the worry: a glint, light sinking in, light
    bouncing off what is near. What is done about each is in the bar's notes.
  Then their lengths are given by the first way, with the app's Measure
  page until Y86 is built.
- **Y9 · The lists checked against the programs · Engineer · S · P2.** Revo
  Scan 6.4.5 and Revo Measure Basic walked through with the scanner on, and
  both parity tables below corrected row by row.
- **Y54 · The card measured · Engineer · M · P1.** The CUDA toolkit
  installed here (a download from NVIDIA, with your go-ahead), then a trial
  of the line finding on Y4's sample frames on this computer's card:
  pictures a second, what it costs to bring a frame from the camera to the
  card, and the card's answer against the processor's. It fixes the CUDA
  version, the oldest card and driver allowed, what must be shipped, the
  language the helper is written in (Rust or C++; both are on this
  computer), and whether 90 frames a second is in reach.
  - **Toolkit installed 3 December**, with your go-ahead: CUDA 13.4.1, the
    newest the driver (617.14) runs without a newer driver, and NVIDIA's
    listed support for the Visual Studio 2026 Build Tools here (MSVC 14.51).
    Taken from NVIDIA's own server; checksum and signature checked first.
    Only the compiler, runtime, headers and checking tools went in: no
    driver (13.x installers carry none), no Nsight, none of the big
    libraries. A first program built for the card (`-arch=sm_120`) ran on
    the RTX 5070 Ti (70 SMs, 16 GB) and matched the processor on a million
    values to the last bit. The trial itself waits for Y4's frames.
  - **The line finding on the card, the night of 3 December** (5e459f7): the
    helper's `centres` command finds every row's ridges, one thread a row,
    bit for bit as the processor does (built with `-fmad=false`, checked in
    `test/compute.test.js`); `compute.js` `cardCentres` keeps it running for a
    scan. Timed on a saved scan's frames redrawn at the full 1600 × 1200, both
    pictures: the centres take 3.3 ms a frame on the card (95% 4.8) against
    8.6 on the processor; with the pairing, all of a frame takes 8.1 ms
    (median) where 11 ms is the budget for 89 a second, but 30 to 38 ms on
    the heaviest 5% of frames. That tail is the pairing on the processor,
    not the pictures' straightening (caching that changed nothing): it grows
    with the centres, about 3 µs each, so a full cross frame of 12,000
    centres took 32 ms. Made a quarter faster the same night (e5e2ed6: the
    depth window tested on the disparity, no point made per curve): 25 ms
    for that frame, and all of a frame 6.6 ms median, 95% 27.3. Next: the
    pairing split across the processor's cores, or on the card.
- **Y106 · The heart tried early · Engineer · L · P1 · by decision 1 · needs
  the scanner.** Y29, matching the laser lines between the two cameras, is the
  least certain item in the plan, and without this Y10 would be written with
  it untried. So before Y10, as a trial to be thrown away: the two cameras'
  pictures of a handful of frames, with the scanner's calibration from the
  project's `param` files; the lines found, matched and measured for single
  frames; and the points laid over what Revo Scan made of the same scene. It
  need be neither fast nor tidy. Y6 found no pictures in the frames file, so
  they come from Y4, with the scanner plugged in. If none can be had without
  driving the scanner, Y10 says so, and the trial becomes route 3's first
  step, with a stop after it.
  - **A first try, 3 December, on the ten frames kept from Y4:** line
    centres found row by row in the left picture (crudely: the brightest
    pixel and its neighbours), each sent through the scanner's own
    calibration (Y111) to where its partner should be in the right picture,
    and counted when a line centre lay within 1.2 pixels of that place.
    - *It works, as far as those frames can show.* With the curves of the
      frame's own family (byte 18: 0 for section 0, 1 for section 1), 583
      and 726 of some 2,600 centres found exactly one partner, on 10 and 12
      of the 17 lines. With either wrong section, 150 to 380 did, which is
      chance.
    - *The scene was out of range:* the matched points lay 0.5 to 1.7 m
      away, where the scanner works at 200 to 400 mm. Held to its range,
      nothing matched, which at first looked like a failure. So nothing can
      be said of accuracy from these frames, and the curves were used far
      outside where they were calibrated.
    - *The left camera is the upper picture,* stored the right way up.
    - The pictures were not looked at. Y106 goes on with Y112's recordings
      of a known scene in range, and a proper line finder (Y28).
  - **The groundwork, the night of 3 December** (no scanner): the line
    finder, the pairing and the points written properly in the app, on the
    calibration reader (Y111), and tried on frames drawn by a made-up
    scanner whose lines are known planes lighting a known surface.
    - *Line centres* (`capture/centres.js`, for every brand): along each
      row, the centre of mass of each ridge above 15% of its height. Of
      five ways tried on drawn ridges (rounded to 8 bits, with noise), it
      was the closest, about 0.015 of a pixel, and the only one that held
      for a line clipped white.
    - *Pairing* (`brands/revopoint/lines.js`): each left centre is tried
      along every line's curve to the right picture; a line counts when the
      right picture has a centre there, the depth is in range, and that
      line's curve back leads to the same left centre. The point is then
      worked out from the two measured places, not from the curve. One
      centre alone can fit two lines, so each run of centres from row to
      row is named by its centres' vote; runs few of whose centres fit,
      runs shorter than 8 rows, and the pieces left where a run's depth
      jumps are dropped. The single line is placed by one camera on its
      sheet and confirmed in the other.
    - *On drawn frames*, 17 cross lines, 15 parallel or the single line:
      flat and tilted surfaces from 210 to 400 mm come back at a median of
      0.004 to 0.012 mm (single line 0.007 to 0.025, one camera), with 95%
      of centres placed and every line named right; across a step of 90 or
      220 mm no point is more than 0.23 mm off; a surface at 700 mm gives no
      points at all, where before the vote it gave wrong ones.
    - *Found on the way, from the scanner's own curves:* each family's
      laser planes meet in a line almost exactly in the cameras' plane (1.2
      mm from it), 60 mm (parallel) and 70 mm (cross) from the left camera;
      the cross lines lean about 31° each way. With the lines meeting there,
      a flat surface lines up the wrong partners with real ones whenever
      the cameras' spacing over the projector's is near a whole number of
      line steps. A made-up projector midway between the cameras did just
      that (every centre fitting two lines); the scanner's spacing avoids
      it, and so does the made-up scanner now.
    - *On the two laser frames kept from Y4* (the room, out of range): 33,000
      centres in the left picture (the room's own edges among them), about
      1,400 to 2,200 placed, at 330 to 440 mm, in 66 to 104 ms a frame on
      the processor. With the scene unknown that proves nothing either way.
    - *Next:* Y112's recordings of the board and a part, laid over Revo
      Scan's points of the same scene (the pass mark, 0.03 mm); the speed
      (89 frames a second needs 11 ms a frame: the card, Y54); and whether
      Revo Scan takes the single line's point from one camera or from both.
  - **The second night, 3 to 4 December** (no scanner, nothing sent to it):
    - *A review of the first night's work* (a49f4a1): a ridge wider than a
      line is passed over whole, not split; two lines close together stay
      two; a run carries on over up to three dark rows; the calibration's
      sections are named by their kind byte, not their place in the file.
    - *Against the scanner's real curves:* Revo Scan's own points from three
      saved scans drawn into both cameras' pictures through the real lenses,
      then worked back. 84 to 96% of centres placed, at a median of 0.004 to
      0.007 mm from Revo Scan's points, 99% within 0.02 to 0.1 mm; a few
      dozen points a scan 0.5 to 2.5 mm off (where lines overlap), and one
      run of 17 points named wrong. Nothing of the calibration is kept or
      committed; the replay is a script outside the repository.
    - *The lines drift:* the cross lines sit a steady offset from their
      curves, different from scan to scan with the same calibration (−0.13
      and +0.50 px in one scan, +0.66 and +1.16 in another, parallel +0.29).
      Partners are now looked for within 4 px, each frame's offset read from
      the centres with one partner, and only then held to 1.5 px around it;
      a reading is taken only when most of the frame bears it out, since a
      surface out of range pairs each line with the one six lines on at a
      false offset (9929016).
    - *The single line:* Revo Scan places it on its sheet by the left camera
      alone. On two saved scans its points lie a steady 0.12 to 0.13 mm
      beyond the surface its other lines make, where the cross and parallel
      lines agree with each other to 0.02 mm: the sheet has drifted as the
      lines did. Ours is placed from both pictures by default, the sheet
      only finding the partner; on the made-up scanner a sheet 0.03 mm off
      moves Revo Scan's way by 0.14 to 0.25 mm and leaves ours where it was
      (39490c3). The sheet-only and on-the-sheet-from-both ways stay as
      options.
    - *The speed* is under Y54.
- **Y111 · The scanner's own calibration read whole · Engineer · M · P1 ·
  done 3 December · no scanner needed.** The calibration Revo Scan copies
  into every project (`param/`), read as numbers and checked against Revo
  Scan's own points (`docs/capture-frames-file.md`, "The calibration files,
  read further").
  - *Read and checked:* both cameras (lens, rotation, the straightened
    pair, 128.545 mm apart), and the laser lines' file: for each of the 34
    cross lines and 15 parallel lines, a curve that says where a point seen
    in one camera lies in the other. Revo Scan's own points fit their line's
    curve to about half a pixel. The file also carries the calibration's
    date (18 November 2026).
  - *Parallel and single line, the same evening:* a saved scan of yours
    holds all three kinds of line. Its parallel frames fit the parallel
    section to 0.8 of a pixel, and each single-line frame is one flat sheet
    to 0.003 mm. A project's line type is a sum of the kinds used (1 single,
    2 cross, 4 parallel).
  - *Read the night of 3 December:* the single line's numbers are a sheet
    in mm, once in each camera; Revo Scan's single-line points lie on it to
    0.0000 mm, so a single-line point needs only one camera (the pixel's ray
    meets the sheet). The eight extra numbers of each line are four corners
    in pixels, bounding where the line is seen between the far (about 410
    mm) and near (about 205 mm) ends of the range. Cross family B is a
    steady half pixel to one side of its curves, the same in every frame,
    row and column: the curves name the line, and the point comes from the
    two pictures. Line by line, Revo Scan's points sit 0.26 of a pixel from
    family A's curves, 0.51 from B's and 0.31 from the parallel ones.
  - *The reader:* `brands/revopoint/calibration.js` reads it all in one
    place for Y27, Y29, Y38 and Y106: the date, the straightened pair, both
    lenses, every line both ways, the single line's sheets, and the steps
    between pixels, partners and points. The serial in the file's head is
    skipped. Tested on a made-up rig, and tried on a real scan: Revo Scan's
    points come back from their two pictures exactly.
  - *Left:* the colour camera against a colour scan (with Y35), and which of
    the two cameras' places Revo Scan takes for a point (step 3 measures
    it).
- **Y112 · Recordings to build on · Both · S · P1 · needs the scanner and
  your hands.** With Y108's reader: a few seconds of raw frames of scenes
  whose truth is known, each right after Revo Scan scanned the same scene
  without anything being moved, so Revo Scan's own points are there to
  compare. The board lying flat at 30 cm, in cross, parallel, single line
  and full-field; the board tilted; a part on markers; the evenly lit
  pictures of the board (the Y16 types, no laser). The three laser kinds
  share one picture type, so one recording can hold all three, switched
  with the scanner's + button while it runs, as a real scan does. Kept in the ignored
  `testdata/capture/`, never committed.
  - *Begun 6 December, then set aside at your word:* one recording, the
    board flat at about 30 cm in cross, with no markers round it and no
    Revo Scan scan of it beside it (4 s, 430 frames written whole; 107 a
    second made, about 89 received, as on 3 December). Left: Revo Scan's
    scan of each scene in marker mode (laser lines track by markers, so
    five or more stickers on the table round the board), parallel, single,
    full-field, the board tilted, a part on markers, and Y113.
- **Y113 · Revo Scan's own calibration watched · Engineer · S · P1 · needs
  your hands.** You run Revo Scan's accuracy check on the board, and later
  a full calibration if you choose, while the cable is recorded with USBPcap
  and the steps are noted: which mode, picture type and light each step
  uses, how many pictures it takes, what it reads, and which files it
  writes back to the scanner. Files are noted by name and size only.
  - *The accuracy check first:* by Revopoint's manual it changes nothing
    in the scanner.
  - *A full calibration replaces the one of 18 November in the scanner.*
    The old one stays in your saved projects, but this app never writes to
    the scanner (REQ-70), so it could not put it back. So a full calibration
    is watched only when the check says one is due, or when you decide.
- **Y10 · Go or no-go · Both · S · P1.** One page: what the scanner gives,
  what the card manages, how the early trial of the line matching went (Y106),
  what the lawyer said if the answer has come, what routes 2 and 3 would cost
  now that it is known, and a recommendation.

### Phase 1 · The bridge

Needs nothing from phase 0 but Y5, and can start beside it. Y101 and Y102 are
the exception: they drive the turntable, not the scanner, and wait on Y100.

**An add-on, off by default** (your word of 3 December: "make this scanner
function a non default add on that must be enabled before use or show in the
ui"). Settings › Add-ons › "Revopoint scanner" switches it on
(`addons.revopoint`). While it is off nothing is watched, nothing shows in
the window, and the bridge's routes refuse. It is not carried by a settings
file taken to another computer. Everything of this plan that reaches the
window goes behind the same switch.

**Other brands later** (your word of 3 December: "prepare for possibly other
brands of scanners to have their own addons that share as much as the core
logic as possible"). The capture code is split into a core that names no
brand and one folder per brand. The core does the watching, the window's
list, the take into a job, the record a job keeps, the scanner's own
calibration, the report's words and fusion. Revopoint lives in
`server/src/capture/brands/revopoint/`: its project reader, its frame
reader, and an `index.js` that tells the core what it needs. Settings ›
Add-ons draws one block for each brand the core has. A brand's settings are
`addons.<id>` and `scanners.<id>`, its routes `/api/scanners/<id>/…`. A
scanner's key includes the brand, so two makers' scanners never meet.
`docs/scanner-addons.md` says how to add a brand and the rules each keeps,
and `server/test/revo.test.js` runs a made-up second brand through the same
core.

- **Y11 · Revo Scan's projects watched · Both · M · P1 · done 3 December.** The projects
  folder (found by itself, changeable in Settings) is watched. A newly
  fused cloud or mesh is offered in the window with its picture, name,
  point count and point distance: "Clean it", "Model it", "Inspect it".
  Read-only, always; a project is never written to.
  - **Built** in `server/src/capture/`: `revoproject.js` (now
    `brands/revopoint/project.js`) reads a project's
    `.revox` (its clouds and meshes, newest first, the point distance from
    the name or the project's settings, the picture, the marker file), and
    refuses any file path that leads out of the project. `watch.js` looks
    at the folder every 3 seconds, reading only the `.revox` times; what is
    there at the first look is listed but not new, and a scan added later is
    offered once its file has held still for 4 seconds. `bridge.js` gives
    the window `GET /api/revo`, the project's picture, and
    `POST /api/revo/take` (now `/api/scanners` and
    `/api/scanners/revopoint/…`), which copies the scan (and, to clean it, the
    marker file) into a new job, after checking the disk.
  - **In the window**: "From Revo Scan" under the drop, three scans at
    first, twelve with "Show all", a new one marked and said. "Inspect it"
    asks for the STEP of the part first. Settings › Add-ons has the switch
    and the folder, shown once the add-on is on (moved there from the Inbox
    pane the same day). The new texts are in all ten languages.
  - **Tested** in `server/test/revo.test.js` on made-up projects: paths
    that lead out refused, a scan still being written not offered until it
    holds still, a take that copies the right files, refusals answered, and
    the project unchanged after.
  - **On the real folder** (read-only): 73 projects, 111 scans (55 clouds,
    56 meshes), each with its count and distance, read in 93 ms; a later
    look takes 22 ms. A cloud taken from the window into a clean job, the
    project's files the same before and after.
  - Not yet: the scan's settings carried into the cleanup (Y13, done since),
    the "Scan" button (Y12, done since), the unknown-version message's test
    project (Y17).
- **Y12 · "Scan" starts Revo Scan · Simple · S · P1 · done 3 December.** The button opens Revo
  Scan 6 (found where its installer registered it) and the app waits beside
  it. When a fusion lands the app comes forward with it. Set to "always",
  the scan goes straight on with no click.
  - **Built** for every brand, in the core: `server/src/capture/program.js`
    finds a maker's program in Windows' list of installed programs (`reg
    query`, read only), else its default folder, and starts it on its own, as
    a person would. A brand only names it (`program` in its `index.js`;
    Revopoint's: "Revo Scan 6", `RevoScan6.exe`). Revo Scan has no Linux
    build, so there is no button on Linux. `bridge.js` adds
    `POST /api/scanners/<id>/scan` and `…/scan/stop`.
  - **How it behaves.** "Scan with Revo Scan" sits under "From Revo Scan"
    once the add-on is on and the program is found. Pressed, it starts
    Revo Scan, or only waits if Revo Scan is already open (it is never
    started twice). The window says what it waits for, with "Stop waiting".
    To clean, that is the next scan fused, cloud or mesh. To model, it is
    the next mesh, since a fused cloud comes first and meshing is the next
    step there. One scan per press. When it lands, the desktop window comes
    to the front: Windows lets a program in the back only flash its button,
    so the window is put on top for a moment.
  - **"Always"** is Settings › Add-ons › "When the scan you are waiting for
    is ready" (`scanners.<id>.go`: 'offer' or 'always'). Set to "always",
    the service takes the scan straight in with the details given when the
    button was pressed, and the window opens its job. Checking against a
    part is only shown, since its STEP is picked first.
  - The app never presses Revo Scan's keys or works its window (REQ-107);
    it only starts it. The texts are in all ten languages.
  - **Tested** in `server/test/revo.test.js`: the registry read and the
    default folder, Linux refused, and running told apart. On the made-up
    brand: not installed said plainly, started once, a cloud passed by
    while a mesh is waited for, one scan per press, "always" taking it,
    inspect only shown, stop, and refusals.
  - **Tried in the window** on the real projects folder: Revo Scan 6 found
    where its installer put it (`reg query` in about a third of a second),
    the button shown, the waiting line, and the Settings choice saved. The
    button was not pressed, so Revo Scan was not started; the projects were
    unchanged. Not tried yet: a real press, a fusion landing while waiting,
    and the window coming forward in the desktop app.
- **Y13 · The scan's settings carried · Both · S · P1 · done 3 December, but
  the turntable.** From `.revox`: the
  point distance into the cleanup's sizes, the marker diameter into marker
  removal, the mode, accuracy and surface type into the report, the scanner's
  serial onto its kept calibration (B2) and its last cleanup preset. A
  turntable scan is named as one where the project says so (Y5), and the
  table's top is then taken off as the base (K8).
  - **Built**: a scan taken keeps `capture` on its job
    (`revoproject.js keptCapture`). The point distance: the mesh's size when
    the scan gives none, and the scan check says where the points read more
    than half again off it (thinned or filled since). The marker size: the
    radius Revo Scan records for each marker in `marker_framework.mkf` (a
    float at byte 92 of each record; 6 mm on all 46 real lists), so dots are
    looked for at that size alone; the list goes in under the scan's own
    name so the cleanup pairs them. The mode: laser or full-field, from the
    line type by how its frames are kept (Y6's table), the number itself
    beside it; accuracy and surface as Revo Scan's own numbers. A "Scanned
    with" line in both reports (`capture/words.js`).
  - **The scanner**: only a key made from its serial (a SHA-256, cut to 16
    characters) is kept, on the calibration; the serial itself never leaves
    the project. A scan from a scanner whose calibration is kept takes it, and
    to clean, the preset last used with it. The first time, the calibration
    asked for (or new scans' own) is kept for that scanner; another scanner's
    is not applied. Settings › Scanner shows "for one Revopoint scanner" with
    "Forget the scanner".
  - **On the real folder**: a marker scan taken and cleaned: 0.301 mm read
    against 0.3 stated, markers 6 mm, the report's line right, the project's
    files the same before and after.
  - **Not yet: the turntable.** Which field says a scan was made on the table
    is not known until Y5, with the scanner; the base is still found by the
    cleanup's own check (K8).
- **Y14 · A part scanned in pieces · Both · M · P1 · done 3 December.** Several scans of one
  group become one pieces job, placed by their marker files or the global
  marker frame where there is one (K27), by shape where not.
  - **A group** is what the person ticks: Revo Scan 6 keeps no groups on disk
    (one scan to a project, a merge a project of its own). Each scan in the
    list beside the drop has "A piece"; from two ticked, "Clean together" and
    "Model as one part" (two to eight, of one program).
  - **To make a part:** one pieces job (`pieces.js`), the largest scan first.
    `capture/pieces.js` places each other scan on it by the markers both saw
    (three at least, by the distances among them, K27's `fitDots`), else
    through a marker frame both fit (six at least), and gives the run point
    pairs from them; scans of one project are left as their files stand;
    the rest are placed by shape, as any pieces job is. A cloud ticked stands
    for its project's mesh, since the run merges pieces as meshes; a project
    with no mesh is refused with what to do.
  - **To clean:** one cleanup with every scan and each one's marker list
    (renamed with it), and a global-marker frame where one is in the project,
    aligned there by markers or shape (K27).
  - **The brand gives** `markersOf(project)` and `frameOf(project)`, marker
    positions only; Revopoint reads its `marker_framework.mkf` and a
    `GlobalMarkers/<id>/fuse.mkf` (not yet seen in a project here).
  - **Tested** in `test/revo.test.js` (placing by shared markers and by a
    frame, left to shape without; the take's names, pairs and refusals).
    Tried in the window on two Merge_05 scans: one cleanup made, Revo's
    projects unchanged. Not run through the engine.
- **Y15 · The raw scan, not only the fused one · Engineer · S · P2.**
  `raw_preview.ply` taken as the cloud to clean, for those who want this
  app's own overlap and marker handling in place of Revo's.
  - **Built 24 December.** "Clean the points as scanned" on a scan's row
    (Engineer), where the project keeps them; its marker list goes along, and
    the job says the points are those before fusion. They are never listed as
    a scan of their own. Tried in the window on a copy of one real project.
  - **What they are:** a preview, coarser than the fused cloud in 56 of 61
    projects here (42 % of its points at the median). For full detail with
    this app's own handling, "Fuse again" from the frames is the better way.
- **Y16 · Straight to inspection · Both · S · P2.** A STEP kept with a part
  name: each new scan of that name is inspected against it and the PDF
  written, with nothing clicked (the measuring plans of Y49 build on this).
  - **Built 24 December**, the other way round: the STEP is a measuring
    plan's, and the plan is kept with a name (*Measuring plans*, "Measure each
    new scan the scanner's program names …", Engineer). A scan that lands with
    no wait for it is measured by the plan when its project has that name, or
    that name and a number set off from it: "Bracket", "Bracket 2",
    "Bracket_03", not "Bracket2" or "Bracket left". One plan a name, the
    longest that fits first. The mesh made of a cloud measured already is the
    same scan. See Y49 for the rest and what was run.
- **Y17 · When Revo Scan changes · Engineer · S · P2.** The reader checks
  the project's version field and the fields it needs, and says plainly
  "this Revo Scan version writes a project this app does not know yet"
  rather than guessing. A test holds one saved project of each version
  seen.
  - **Built 24 December.** A new version that still has what the reader needs
    (its version, its clouds and meshes with their files, its scan) is read
    and marked "?" as before. One that has not, or that cannot be read at
    all, is counted and said in the window, "This version of Revo Scan (7.0)
    writes a project this app does not know yet". The test
    (`test/revoversions.test.js`) holds a project of 6.0 and one of 6.1, with
    their texts emptied, and fails when a version is called known without
    one. Files Revo Scan writes beside them (frames, markers, `Pl.bin`)
    refuse another layout by themselves (Y18).
- **Y96 · Other Revopoint scanners, by the bridge · Both · M · P2 · needs
  projects from other models.** The bridge reads what Revo Scan 6 writes, so
  it should take a scan from any scanner Revo Scan 6 drives, not only this
  one. Tried on projects from other models as they can be had (a client's, or
  one you are given), read-only as always. The app then lists the models it
  has seen work, and for any other says so plainly (Y17) and carries on with
  what is plainly there. Scans kept by the older Revo Metro program are looked
  at in the same way: whether its projects can be read at all is not yet
  known. Routes 2 and 3 stay with the MetroY Ultra.
- **Y101 · The turntable connected · Both · M · P1 · needs Y100.** Revopoint's
  two-axis turntable found over Bluetooth by its name, picked from a list,
  connected with one click, and joined again by itself the next time. It uses
  the computer's own Bluetooth, whichever way the scanner is connected.
  Everything Revo Scan and the users' tools do with the table by hand is here
  (the turntable's parity table).
  - **Its state in plain words**: connected; switched off or out of reach;
    held by another program (it serves one at a time, so Revo Scan or a phone
    must let go of it first); or this computer has no Bluetooth, or it is
    switched off, with what to do: a USB Bluetooth adapter serves.
  - **Turning, by hand from the window**: by a typed angle either way, a full
    turn, on until stopped, back to zero, stop; its speed and its direction.
  - **Tilting**: by a typed angle, to 10, 20 or 30° either way with one click,
    back to level, stop; its speed.
  - **Keys** for turn and tilt, set to taste with the rest of Y79's. The angle
    the table reports is shown.
  - **Stop is always in reach and always works.** A lost connection ends the
    table's programme at once; it is never left running blind.
  - **It never moves unasked** (Y79). A tilt limit can be set per part, since
    a loose part slides at 30°. Its firmware is never written.
  - **Lost and found again** with no restart; a programme waits at its stop
    and goes on when the table is back.
  - **Our own code, written from the facts**, by your decision of 2 December.
    Nothing of the users' project is copied: its licence, the GPL, does not go
    with this app.
  - Other tables, Revopoint's large one among them, would be further fillings
    of the same interface. None is promised.
- **Y102 · The table's programme · Both · L · P1 · after Y101.** Rounds of
  turns and tilts: for each round the tilt, a step angle or a steady turn, the
  number of stops, the wait at each and between rounds, the speed and the
  direction, and where the table is left at the round's end: at zero, where
  the round began, or where it stands, with the tilt put back or not. Kept by
  name per part or fixture. Revo Scan 5 lost this and Revo Scan 6 has not
  brought it back; its users have asked since 2023 and built their own.
  - **Ready-made**: a full turn at each of three tilts with one click, as the
    users' tools have; and a plain turn in steps.
  - **While it runs**: pause, go on, stop, and one step forward or back by
    hand.
  - **With the bridge** it runs while Revo Scan scans: the app turns and tilts
    the table, Revo Scan records on the markers, and the app says when to
    start and when to finish. Not tried yet: it is the first thing done with
    Y101.
  - **No shot at each stop while Revo Scan scans.** One user's tool gets one
    by pressing Revo Scan's capture key. By your decision of 2 December the
    app does not: it never works Revo Scan's window. With the bridge, Revo
    Scan records through a steady turn or through the stops; a shot at each
    stop comes when the app drives the scanner (Y33).
  - **For photographs**: the wait at each stop, with a tone (Y76), so a camera
    can be worked by hand. The app triggers no camera.
  - **With nothing scanning**: the table runs its programme by itself, as its
    users' tools let it.
  - Revo Scan's own automatic turntable mode needs the table for itself, so
    for each scan it is the one or the other.
  - **Driving the scanner** (Y33), each stop is a shot by itself.
- **Y86 · The accuracy check · Both · M · P1.** A guided check on a scan
  of a reference object, from any route: ball spacing, ball size and
  form, flatness, a length. For a bar, seven positions through the
  scanner's volume, as the published method lays down, and the spread
  between them. The error set against the scanner's stated figure, pass
  or fail; a dated PDF, and a chart of the scanner's checks over time; a
  reminder when the last check is old.
  - **Reference objects kept by name**: the board, your bars, a gauge
    block, each with its values, how well they are known and where from
    (the scanner itself, a gauge block, a lab), its material and the
    date. A wizard gives a new bar its length in the first, second or
    fourth way.
  - **The report says what the check can prove.** With a bar valued by
    the scanner: "unchanged since" and "as good as Revo Scan". Only with
    a certified length behind it: "within the stated accuracy".
  - **Reflections kept out of the ball fit.** The belt of points next to a
    ball's tube, shaft or post, and next to the plate, is left out; points
    that do not belong are thrown out and counted; each ball's diameter and
    roundness are reported, against its certificate where it has one. A ball
    that reads small, or out of round, by more than the scanner's stated error
    is named, and the check does not count it.
- **Y87 · Accuracy trimmed · Engineer · M · P1.** From a check's scan, a
  correction of length per axis and over the volume, kept per scanner
  with its date, temperature and the object used, applied to that
  scanner's scans and named on their reports. Refused when the object is
  not good enough to justify it, or when the error is so large that the
  scanner wants calibrating instead.
- **Y88 · Temperature · Both · M · P2.** The scanner's temperature at
  calibration and at each scan where it can be read (Revo Scan's project
  file holds both for its ball plate check), with a warning past ±2 °C.
  For inspection: the part's material and temperature typed in, and its
  dimensions brought back to 20 °C on the report.
  - **The scanner's half, done 3 December.** With the Revopoint add-on on,
    the scanner's temperature is read from the cable once a minute, as Revo
    Scan does (`brands/revopoint/device.js` and the `s2c-revopoint` helper;
    docs/capture-usb.md says what is sent and what is dropped). It is shown
    under "Scan with Revo Scan" and kept with each scan taken, as the reading
    nearest the scan's time. It is said on the report, with its calibration
    temperature when Revo Scan was seen reading it, and with a warning past
    2 °C. Tried live: 29.1 °C. Still to do: the ball plate check's
    temperatures from the project file, and the part's own material and
    temperature. The helper is in the installers (`resources/revopoint-hid`;
    a build without it is refused), tried by packing an app on Windows. On
    Linux a udev rule lets the person at the computer open the scanner: the
    .deb installs it, and from an AppImage the window shows the one command
    that does (docs/scanner-addons.md). The Linux half is compiled and
    answers "no scanner" in WSL, but it has not been tried on a scanner.
  - **The part's half, built 24 December** (`server/src/parttemp.js`). The
    part's temperature is a field of its own beside the serial number, in New
    scan and in the look before a check, where its material is asked for too
    (Engineer). A check against a CAD part scales the scan back to 20 °C
    before anything is read off it; the report, the inspection PDF, its data
    and the record say from what temperature, by what growth and with what ±.
    The growth is a handbook's middle figure for the kind of material (23
    kinds; the metals, ABS, PC, nylon, PMMA, ASA, PETG and PP set against
    published tables on 24 December, PLA, POM, PEEK and zamak not); one not
    known, or filled with fibres, is not guessed at: "24 ppm" behind its name
    sets it. What a part is only plated with does not count.
  - Tried on the charger, checked in the app at 20 °C and again as PLA at
    40 °C: 121.747 mm across became 121.577, as reckoned.
  - **The ± counts, 24 December.** What bringing a part back leaves open (the
    material's spread and a degree of the typed temperature) is a share of a
    length, as the scale of a calibration is. It joins the scanner's error the
    same way (`errorWith` in `server/src/inspect.js`): by its own length in
    the ± of each point, face, size and feature, by half the part in the whole
    part's verdict, and by the lever from the datums where a plan sets the
    scan by them. A verdict it could turn either way is "cannot be told", with
    the temperature named as the reason. With no scanner check on record it
    counts alone. Tested with made-up readings, not on a part measured warm.
    A part typed as 20 °C, or with no temperature, has no such ±, though its
    thermometer may be a degree out too; checks made before this keep theirs.
  - **The ball plate check's temperatures** are read from the project file
    (`measurement.scan_temp` and `cal_temp`) and kept with the scan where the
    cable gave none. All 106 projects here hold 0 for both, no check having
    been made, so no filled one has been read.
- **Y89 · Nothing of ours costs accuracy · Both · M · P1 · done 3 December.** A "measuring"
  cleanup preset that moves no point: no smoothing, no thinning, nothing
  filled. Every step that does move points says by how much. Each
  inspection report states the scanner's last check and its error, and a
  dimension closer to its limit than that error is reported as "cannot
  be told", not pass or fail.
  - **Measuring**, a fourth built-in preset ("Measuring: no point moved"):
    the base, the loose pieces, doubled layers and stray points taken away,
    marker dots cut out and their places left empty (a new preset switch,
    `fillDots`), nothing smoothed or thinned, no mesh.
  - **How far, said:** smoothing already said it; now scaling says how far
    its furthest point went, a mesh smoothing says its limit, and the mesh's
    detail smoothing says its own, in the cleanup report.
  - **The scanner's error in the inspection:** until the accuracy check is
    built (Y86, waiting on the ball bars), the last check is the scanner's
    calibration in force: the scatter of its balls about their fit and its
    scale's uncertainty over half the part, together (`inspect.js`
    `scannerCheck`). Both reports state it, or that none is on record. The
    share of the scan is read again at T − error and T + error: a pass only
    when it passes at the first, a fail only when it fails at the second,
    and "cannot be told" between. Y86 gives the same field its own figure
    when it lands. The verdict is the inspection's share of the scan, not
    named dimensions yet (Y48 and Y94 bring those).
  - **Tested** in `test/inspect.test.js`, `test/cleanpresets.test.js` and
    `test/holeclass.test.js`. Not run through the engine.
- **Y107 · A record behind every report · Both · M · P1 · done 3 December.** An inspection
  report or an accuracy check has to be something that can be made again. Kept
  beside each, as a plain file: the scan and a fingerprint of its file; the
  scanner, its firmware, and the route the scan came by, with Revo Scan's
  version; the calibration in force and its date; the last accuracy check, its
  error, and any trim applied (Y87); the cleanup steps as they ran; the
  alignment; the measuring plan as it stood (Y49); the app's and the engine's
  versions; who, when, and the temperature where known; and "trial" where it
  applies.
  - **The same scan and record give the same report**, to the figures printed,
    and a test holds that.
  - **A report says what has changed behind it** when it is opened later: a
    newer calibration, a plan since edited, a check since failed.
  - The pieces exist in Y52, Y86 and Y89; this ties them into one record.
    Nothing is sent anywhere.
  - **Built:** every finished run writes `<part>_record.json` beside its
    reports (`server/src/record.js`): the job's own files (the scan, the CAD
    part, a marker list) with their sizes and SHA-256; the route (scanner
    add-on, dropped, inbox, command line, AI agent); the scanner as its
    capture says, with Revo Scan's version; the calibration and its date;
    the scanner's last check and its error (Y89); the cleanup before
    modelling and the preset; the preparation; the fit onto the CAD part;
    the tolerance; the figures the report prints; the app's version and the
    engine's pin and page version; who (the company the reports carry) and
    when; and the report's own fingerprint. Firmware and trim are there as
    null until something gives them (Y87); nothing is guessed.
  - **The scanner's temperature and "trial", since 24 December.** The
    temperature is the capture's own (Y88): at the scan and at its calibration,
    null where it was not read. "Trial" is REQ-42's: a scan whose points this app
    put together from the scanner's saved frames (own fusion) is marked in the
    window, in the log, in the record, over the verdict of the report and the
    inspection PDF, in the cleanup's report and in the report's JSON and CSV. A
    scan taken as Revo Scan fused it is not marked: its points are Revo Scan's.
    The mark goes when a route is put on one list (`capture.js` `PROVEN`),
    which is for a passed accuracy check (Y86) and is empty. Not marked: the
    STEP's drawing. The direct route has no scans of parts yet; it gets the
    same mark with its first.
  - **What has changed behind it:** `GET /api/jobs/<id>/record` reads the
    record again and says what has changed: a file of the job, a newer
    calibration of the same scanner (or the one used gone), another version
    of the app. The part's page shows it under the verdict.
  - **Tested** in `test/record.test.js`: the same run gives the same record
    and the same report bytes; a figure changed gives another fingerprint;
    each change is found. The route tried on a scratch service.

### Phase 2 · Own fusion from Revo Scan's frames

Y6 found the file readable on 2 December, and decision 1 allows it.
What is in it, and how it is laid out, is in `docs/capture-frames-file.md`.

- **Y18 · The frames reader · Engineer · M · P1 · done 3 December.** Frames,
  poses, markers and calibration out of a project, from a copy or a read-only
  snapshot, in pieces so a 560 MB scan needs no 560 MB of memory.
  - **Built** in `server/src/capture/frames.js`, with no new package: Node's
    own SQLite (`node:sqlite`, in Electron 45's Node 24). `openFrames` checks
    the disk first (`checkRoom`), copies the frames file into a work folder,
    sets its header back and opens the copy read-only. One frame is read at
    a time; `close()` deletes the copy. It gives the camera from `Pl.bin`,
    each frame's pose, laser points with weights or depth turned into points
    (full and half size), the frame's markers and the global markers.
  - **Refuses plainly**, with the code `frames-unreadable`: another header, a
    file version other than 2, a missing frames file, a blob cut short, a
    count that does not match its length, a camera file of the wrong size.
  - **Tested** in `server/test/frames.test.js` on made-up projects: a plane
    put into depth and laser frames through three poses comes back within
    0.012 mm; the project folder is unchanged and the work folder empty
    after; a full disk is said before anything is copied.
  - **On the four real copies** (the probe now uses this reader), the same
    as Y6: 0.050 mm full-field, 0.030 mm laser type 2, 0.032 mm type 7, and
    0.29 mm for the half-size depth mode.
  - In the window since Y19 (3 December).
- **Y55 · The sums on the card · Engineer · L · P1.** The helper program with
  its CUDA kernels and, built without CUDA, the processor twin; the service's
  side of the pipe in `server/src/capture/compute.js`; the card chosen through
  `hardware.js`; "GPU, CPU or Auto"; and a test that holds card and twin to
  the same answer. Built here because fusion is its first user; route 3 adds
  the cameras to the same program. It is built by a script on Windows and
  Linux and pinned by its hash, as llama-server is, and what it adds to the
  installer's size is stated.
  - **Begun 3 December**, for fusion: the helper
    `native/capture-helper/s2c-capture.cu`, our own CUDA (a hash table of
    cells on the card, sums in double, the table grown as it fills, the
    cells sorted on the way home). It is built by
    `scripts/build-capture-helper.mjs` for Turing to Blackwell cards, with
    the CUDA runtime linked in, so only the driver is needed: 1.1 MB.
    `server/src/capture/compute.js` streams it the frames and chooses GPU,
    CPU or Auto (the card asked of the helper itself, not `hardware.js`).
    `test/compute.test.js` holds it to the processor: the same cells and
    frame counts, sums to 1e-9, clouds to 0.001 mm.
  - **In the installers, 24 December.** What NVIDIA lets one pass on did
    not fit: its licence for the CUDA toolkit (13.4, section 1.2, point 5)
    forbids using it so that it comes under an open-source licence, and the
    helper is AGPL-3.0-only with that run-time linked in. So the run-time is
    left out, not argued over. The helper is now an ordinary C++ program
    (`s2c-capture.cpp`) that calls the card's own driver library, found when
    it runs, and carries its kernels as PTX (`s2c-capture.ptx`, kept beside
    `s2c-capture.cu` and held to it by a hash). Nothing of NVIDIA's is
    shipped (`NOTICE.md`). That compiled kernels of our own may be shipped is
    my reading, as other open programs do it; it goes on the lawyer's list
    with the rest (Y2).
    - **What it adds:** 210 KB on Windows, 72 KB on Linux (it was 1.2 MB).
      It builds with MSVC or c++, no CUDA toolkit, so GitHub's installers
      can build it; nvcc is needed only after a change to the kernels.
    - The build scripts and the workflow build it, `electron-builder.yml`
      takes the one file, and `after-pack.cjs` refuses a build without it,
      with one older than its source, or with the CUDA run-time in it.
    - Not pinned by a hash, as was planned: it is built here from source
      with each installer, not fetched as llama-server is.
    - **The choice:** Settings › Add-ons › "Fuse scans again on": Auto, the
      graphics card, or the processor (`capture.compute`), shown in Engineer
      while the add-on is on, with the card's name or why there is none. On
      Auto a computer with no card, or a card that fails or runs out of
      memory on the way, uses the processor.
    - **Tried:** `test/compute.test.js` on the RTX 5070 Ti, on Windows and on
      Linux (Ubuntu in WSL): the same cells, sums to 1e-9, clouds to
      0.001 mm, the lines' centres to the last bit. A real laser scan (2,066
      frames, 9 million points) at 0.1 mm gave the same 4,261,784 points and
      figures by the new helper and the old. NVIDIA's assembler takes the
      kernels for every card from Turing to Blackwell.
  - **Not yet:** an installer built with it (its parts are tested, no
    installer was made), an older card or driver, the .deb and AppImage, and
    what a live scan may take of the card (Y56).
- **Y19 · Fusion at any point distance · Both · L · P1.** The frames placed by
  their poses and fused on the card at the distance asked, 0.05 mm upward,
  into the cleanup's cloud. Each point keeps how many frames saw it, from what
  angle, and how far they disagreed. Laser frames come as points, full-field
  frames as depth (Y6). For the half-size depth mode, whose stored poses
  disagree by tenths of a millimetre, the frames are first placed on each
  other (Y63, Y64), and the result is held to Revo Scan's cloud of the same
  frames.
  - **Built 3 December**, on the processor first, then on the card, as you
    asked: `server/src/capture/fuse.js`. Each point a cell's weighted mean,
    with how many frames saw it, their angle to it and the scatter along
    its normal; the cleanup's cloud file now keeps those three. A distance
    too fine for the memory is refused before it runs out. Tested on
    made-up frames (`test/fuse.test.js`) and tried on the four real copies
    with `scripts/capture-fuse.mjs`.
  - **Against Revo Scan's own cloud**, at its own distance: every one of
    its points has one of ours near. Ours seen by four frames or more lie
    0.012 to 0.013 mm from its surface (laser) and 0.032 mm (full-field);
    seen by one frame, 0.06 and 0.13 mm. The half-size depth mode was
    0.26 mm off, and is placed first since 24 December (below).
  - **What 0.05 mm gives:** only what the frames hold. The laser copy's
    points are sparser than 0.05 mm, so there each cell holds one point
    and nothing is averaged.
  - **Speed:** about 4 s for 2 million points on either; the card bins
    in 0.4 s, but the processor's binning is barely slower, and the
    normals, on the processor either way, are most of the time.
  - **In the window, 3 December**: a Revo Scan cloud whose project kept
    its frames has "Fuse again at [ ] mm" beside Clean it, Model it and
    Inspect it. Ticked, the scan is made again here from the frames at
    that distance, on the graphics card where there is one, and taken in
    as a cloud that keeps how sure each point is; the fusion's progress
    shows above the list, and the report says the scan was fused again
    here. The project is only read: the frames are copied into the job's
    folder and the copy deleted after. A merged project's frames file,
    which holds no frames, is not offered.
  - **Tried** in the window on the cap's project: 2,722 laser frames,
    21.4 million points, fused at 0.2 mm into 5.5 million on the card in
    27 s and opened in a cleanup; Revo Scan's projects unchanged.
  - **Half-size depth, 24 December**: `server/src/capture/settle.js`. Before
    such frames are fused, every frame is placed on the surface all of them
    make, three rounds, from 3 mm cells to 2 mm; the whole is then brought
    back to the scan's own place, and the new places are taken only if the
    frames lie nearer each other. Nothing is asked; the log says it.
    - On five real scans (224 to 939 frames), 1 mm cells seen by four
      frames or more: the frames' scatter 0.253 to 0.140 mm, 0.246 to
      0.151, 0.211 to 0.174, 0.202 to 0.188 and 0.170 to 0.163.
    - Against Revo Scan's cloud of the same frames, at its own distance,
      on the four of them that have one, points seen by four frames or more
      (the whole brought onto theirs by one rigid move): 0.169 to 0.139 mm,
      0.377 to 0.306, 0.247 to 0.227 and 0.228 to 0.222. The first scan's
      cloud lies 0.3 mm beside theirs as a whole.
    - **Not as good as the other modes, and it cannot be by placing
      alone.** Even with each frame placed on Revo Scan's own cloud (a
      trial, two scans) the fused points lie 0.10 and 0.18 mm from it: the
      depth in one frame is wavy by that much. Revo Scan must smooth it.
      More rounds bring the frames nearer each other but bend the whole, so
      there are three. It adds about 10 s to 900 frames.
    - **Not yet:** a sixth scan (812 frames, 101 million points), too big for
      the card at its own distance, was tried only at 1 mm (0.192 to
      0.179); the wave in one frame's depth taken out; frames that
      kept their markers placed by those as well (Y64).
- **Y20 · Sureness shown and used · Both · M · P1.** The cloud coloured by
  that disagreement; the scan check and the inspection report say where the
  scan itself is unsure, in mm, instead of treating every point alike. The
  part's tolerance reading takes it into account.
  - **Built 3 December**: `server/src/sureness.js`, read in the scan worker.
    In a cleanup, "Colour by: how sure" colours each point by how far the
    frames that saw it disagreed, blue none to red at the 95th percentile,
    grey where one frame alone saw it (nothing checked it). In a run, the
    tolerance reading takes the scan's own scatter from its frames in place
    of the guess from the mesh's roughness, and says so; the places where
    the frames disagree by more than a third of the tolerance are found and
    given in the part's axes. The scan check warns when that is 5 % of the
    scan or more, or when half of it was seen by one frame only; the part's
    report and the inspection report say how sure the scan is, with those
    places in mm; the record keeps it (Y107). A scan without frames gives
    none of this, and nothing is made up for it.
  - **Tested** on a made-up plate (`test/sureness.test.js`) and seen in the
    window on the cap fused at 0.2 mm: 42 % of its points seen by one frame
    only (much of it the background a cleanup cuts), the rest's frames
    disagreeing by 0.027 mm at the median. Not yet through a whole run with
    the engine.
- **Y21 · Frames edited · Engineer · M · P2.** A slider through the scan in
  time; a stretch of frames dropped (the moment the part was knocked); a
  region fused again finer. Revo Scan's Key Frames Edit, with the result
  still a list of steps.
  - The slider and a stretch dropped are Y119, built 7 December.
  - **A region fused again finer, built 24 December** (`finerOf` and
    `partFrame` in `fuse.js`, `public/app/finer.js`). *Finer in a place*
    under a scan opens its frames' view; a click on the scan marks a place,
    with how far round it and how far apart its points are to be, up to
    twelve. Each is a step under the scan's row that can be unticked, and
    *Fuse again* takes the ones ticked. What falls in a place goes into finer
    cells, the rest into those asked: no point is in both. The job and its
    report say it. The places are kept while the window is open, not after.
  - **Tried** on a real laser scan (3,179 frames), read only: at 0.4 mm
    494,892 points in 5.8 s; with one place of 6 mm at 0.1 mm 3,892 points
    there in place of 680, 498,128 in all, in 5.9 s; the whole scan at 0.1 mm
    is 2,865,159 points in 40.5 s and has 3,880 there. **Not tried:** the
    way from there to a mesh, whose edge length goes by the cloud's usual
    point distance, so a mesh of the whole may not keep the finer place.
- **Y22 · The poses checked · Engineer · L · P3.** The marker positions
  solved again over all frames and compared with Revo Scan's own: how far
  the two differ is a reading of the scan's trustworthiness.
- **Y71 · Revo Scan's scans mended · Both · L · P1.** The mending pass (Y63)
  run on a Revo Scan project's frames: those placed wrongly, the doubled
  layers and shifted copies users report, are found, placed again or left out,
  and the scan fused again. Each change is a step that can be undone. The
  first use of the tracking work, on real scans, before the app drives
  anything. The first case is in hand: in a laser scan read for Y6, 21 of 714
  frames land on nothing Revo Scan kept.
  - **Built 3 December**: `server/src/capture/mend.js`, for every brand that
    reads its program's frames. "Check its frames" beside "Fuse again" fuses
    every frame coarsely (1 mm cells), then looks a sample of each frame's
    points up on what the others saw. A frame landing on nothing they saw is
    proposed to be left out; one lying off their surface by more than four
    times the scan's own spread (and 0.1 mm) is placed again on it, point to
    plane, or left out where it cannot be. Frames of one kind within three of
    each other are one step, said in words under the scan's row, each
    ticked; fused again, the steps ticked mend the scan, and a step unticked
    is undone. The check is kept for the project as it stands: changed in
    Revo Scan, it must be checked again. The job keeps how many frames were
    left out and placed again, and the reports say so. The project is only
    read.
  - **Tested** on made-up frames (`test/mend.test.js`: one stored shifted
    and turned is placed back within a few hundredths of the part, two of
    something else are left out, and the fused scan lies on the part again)
    and in the window on three real laser scans: the cap, 2,722 frames
    checked in 9 s, 21 steps (60 frames left out, 15 placed again from about
    0.15 mm off to 0.025 mm); the others 5,383 and 5,619 frames in 13 and
    20 s. The cap fused mended at 0.5 mm in 7 s on the graphics card. Still
    to do: the bench scans Revo Scan gets wrong on purpose (phase 2's list),
    to see the check finds what is known to be wrong.
  - **Placed by their markers too, 6 December** (8fa0c45). Where the frames
    kept their markers, the check also tracks every frame by them (Y59 to
    Y64: the map solved at the end, each frame's dots paired again) and
    brings those places into Revo Scan's world by one rigid move.
    - A frame the surface would leave out is placed by its markers when
      its points then lie on the others' surface.
    - So is one that lies on them already, but clearly nearer by its
      markers' place: 1.5 times nearer, more than 0.06 mm off by Revo
      Scan's, from a place 0.5 mm apart. This is the bench's surface judge
      at work in the app.
    - The check says how many frames the markers placed and how far from
      Revo Scan's places, in the window and the log (Y22's reading).
    - On real projects: 2e8df7b4 51 frames placed by their markers and 7
      fewer left out; e1f6f02a 13 and 3; 28772269 2 and 2; 3c369296 8. A
      scan of 6 December: 8,981 of 8,991 frames placed by their markers, a
      median of 0.018 mm from Revo Scan's, nothing to move.
    - The check takes about 1.6 times as long (5,619 frames: 19 to 30 s).
    - Tested on a made-up scan whose frames keep their markers
      (`test/mend.test.js`): a frame stored 8 mm off, left out by the
      surface, is placed back within a few hundredths by its markers.
    - Fused and compared, 6 December: four projects fused at 0.3 mm as
      Revo Scan placed them, mended by the surface's steps alone, and
      mended by every step. Each was read by its scatter (cells three
      frames or more saw) and point to plane against Revo Scan's own
      fused cloud, whole and where the frames moved by their markers land.
      The markers' steps never made a figure worse. Where they moved
      frames, the cloud came nearer Revo Scan's (95%: 2e8df7b4 0.510 to
      0.435 mm, e1f6f02a 0.308 to 0.281, 3c369296 0.670 to 0.655;
      28772269, two frames, alike). 2e8df7b4 gained most: whole scan 95%
      0.544 as placed, 0.493 by the surface, 0.451 with the markers, and
      92,000 fewer points from the same frames (moved frames falling on
      surface the others drew). Scatter barely moves (0.048 to 0.047 mm
      at most), as a few dozen frames among thousands would. Most of the
      mending's gain is still the surface's frames left out. Revo Scan's
      fused cloud is its own cleaned fusion, a reference, not the truth.
  - **Full-field frames, 24 December.** Tried on 13 real full-field scans
    (1,400 frames, all with markers): 0.4 to 10 s a scan, nothing proposed;
    the frames' markers lie a median of 0.002 to 0.036 mm from Revo Scan's
    places. So these scans had no bad frame to find, and four frames of
    each were moved on purpose, in memory.
    - The laser's test missed nearly all of them: a full-field frame is
      mostly flat, and a frame moved along a flat face still lies on it. A
      depth frame is now also read by the root mean square of its
      distances, where the edges count, and by how far it lies from its
      markers' place: 0.12 mm, or six times the scan's median.
    - With markers, every frame moved 0.5 or 2 mm on five scans is found
      and placed within 0.07 mm (most within 0.03). At 0.2 mm, 23 of 28 on
      seven scans.
    - With the markers hidden, 27 of 28 moved by 0.5 mm and 16 of 20 moved
      by 2 mm are found, and placed about 0.15 mm from their place (0.07 to
      0.68): a flat part holds a frame loosely. Two good frames of the
      1,400 were proposed as well, each a step that can be switched off.
    - The rigid move between the markers' world and Revo Scan's now leaves
      out frames three times the median apart, not only those over 1 mm.
      The laser scans' steps are the same as before.
    - **Not yet:** a full-field scan known to have gone wrong in the
      scanning, as phase 2's list asks.

### Phase 3 · Driving the scanner

First planned to wait for Y10; going on since 3 December, by your word that
day, in the steps of "Next, in order". The first usable thing is a laser
cross scan on markers over the cable (Y23 to Y31).

*Connection*

- **Y23 · The device helper and the cable · Engineer · L · P1.** The helper
  program: scanner found when plugged in, opened, model, serial, firmware and
  last calibration date read, lost and found again without a restart. The
  port's speed is read: Revopoint asks for a USB 3 port, and on a slower one,
  or behind a weak hub, the app says so rather than scan badly. Windows and
  Linux, both from the start (decision 6), each tested on its own system.
- **Y24 · Host and Client · Both · L · P1.** The same over Wi-Fi: the
  scanner's own hotspot, and the scanner on your network, found by itself or
  by a typed address. The network's name, password, region and mode set from
  the app. A warning in Host that the PC has no internet meanwhile; frame rate
  and lost frames shown, since Wi-Fi drops them. The grip's battery level is
  shown where the scanner gives it, and the firewall's question on first use
  is explained before it appears.
- **Y56 · The card shared · Both · S · P1.** What a live scan may take of
  the card's memory, read from what is free; a local AI model held back
  while scanning and loaded again after; a plain word when the card is too
  small, its driver too old, or neither NVIDIA's nor AMD's (Y58), and the
  processor takes over.
- **Y25 · If the scanner asks who is calling · Engineer · S · P1.** Revo
  Scan's licence says the program verifies the scanner. If the scanner in
  turn needs an answer from Revopoint's program before it works, the app
  does not forge one: route 3 stops there.
- **Y104 · Who has the scanner · Both · S · P1.** The scanner's cameras serve
  one program at a time. When Revo Scan has them, or a video-call program has
  taken the scanner for a webcam, the app says so, naming the program where
  Windows tells it, and offers the bridge, instead of "not found". It lets go
  of the scanner whenever it is not scanning, so Revo Scan can be started
  without pulling the cable and each scan can go by either route. If Windows'
  camera privacy switch is what keeps the pictures back, the app says so, and
  where the switch is (Y4).
- **Y105 · The laser kept in hand · Both · S · P1.** Once the app drives the
  scanner, the laser is its to answer for. It is on only while a preview or a
  scan runs and the window shows it; off after a set time paused (Y79), when
  the connection is lost, and when the helper stops for any reason. Y3 and Y7
  find out whether the scanner puts it out by itself when the program goes
  away; if not, a small watcher beside the helper does. An outside agent (Y43)
  cannot switch the laser on unless a person at the computer has allowed it
  for that session. The laser's class, and what it asks of whoever is in the
  room, are read from the scanner's label and manual (Y84) and shown in the
  first scan's walk-through (Y98).

*Reading the streams (planned 3 December, after the streams were read by
hand)*

What was found on 3 December (docs/capture-usb.md):

- The scanner keeps the mode Revo Scan last set.
- Each mode has one picture type: YUY2 1600×1200 for the laser modes, Y16
  800×1800 for full-field.
- Opened in that type, the stream comes at once with nothing sent. Opened
  in any other type, the scanner goes back to its start-up state.
- Each frame says what it is: byte 18 gives the line family (0 and 1 for
  cross, 4 parallel, 2 single line, 0 in full-field), bytes 20–23 the
  scanner's clock, and bytes 8–15 the buttons.
- In full-field the scanner sends its own depth map in every frame.

So route 3 can be built in two steps. The first sends nothing at all.

| | Rate | Size of a frame | What the frame holds |
| --- | --- | --- | --- |
| Laser modes | 89 a second | 3.84 MB | the left camera above the right, 8-bit 1600×1200 each |
| Full-field | 7.8 a second | 2.88 MB | the scanner's depth map (16-bit, 0.01 mm), then four 8-bit camera pictures, all 800×600 |

- **Y108 · The streams read as Revo Scan left them · Engineer · M · P1 ·
  nothing sent.**
  - **Tried on the scanner, 3 December, with you in the room.**
    - *The laser goes out the moment the stream stops* (seen by you, three
      times; the reader let go 32–35 ms after a stop). Y105 therefore rests
      on closing the stream, with no command needed.
    - *The first open reset the scanner:* nothing came for 8 s, then it
      dropped off USB and came back in its start-up state (you saw and heard
      nothing). Since then the laser type opens at once (first frame after
      0.53 s).
    - *In its start-up state the scanner sends 29.4 frames a second* (its
      clock steps 33–34 ms), not the 89 that Revo Scan's settings give.
      Frames missed are therefore counted against the step its clock takes
      most often (ca4854f). The bare reader missed none in 24 s; through
      the service and window, 2 of 277 and 5 of 653, none of them inside a
      recording. The likely cause is the reader waiting on its output when
      the service reads slowly. Moved off the camera's thread the same
      night: the reader's lines now go out on a writer thread of their own.
      Late previews are let go past 4 MB waiting. Frame lines are let go
      only past 64 MB, and then said as `lost <n>` (the stream's `unsaid`).
      Built on Windows and on Linux (WSL), with no warning. To be checked on
      the scanner: the frames missed through the service against the bare
      reader's.
    - *Buttons, live:* plus, M and minus came through each time. Start came
      through as well (code 0x72, held 0.2–0.4 s): the earlier misses were
      presses made after the stream had stopped, because messages over
      Remote Control arrive late. In the start-up state plus and minus do
      not change the lines; Revo Scan does that by command.
    - *The window:* Live view, the picture (400 × 300 from the left
      camera), the rate line, Record 3 s (88 frames written whole, 0 left
      out) and Stop all worked. Left unwatched, the service stopped the
      stream after 10 s, as meant.
    - *Full-field, the same evening:* after you had Revo Scan open and
      closed it, the full-field type still reset the scanner on its first
      open (first frame at 11.8 s), so Revo Scan had not left it in
      full-field (or put it back on closing). From then on it opened at once
      (0.48 s). In the start-up state it sends 3.3 frames a second (307 ms),
      not the 7.8 seen under Revo Scan's settings, with none missed. The
      depth map reads in 0.01 mm (3.9 % of the room in range, around
      358 mm), and the four pictures are there. The header carries the
      buttons in this type too.
    - *Revo Scan would not start from your shortcut* that evening, and no
      crash was logged. Started from its program file (as "Scan with Revo
      Scan" does), it opened at once.
    - *Parallel lines, the same evening:* set by you in Revo Scan's
      preview, then Revo Scan closed. The scanner **kept them** (every frame
      parallel, opened at once). It makes a frame every 9.33 ms (its clock
      steps 9, 9, 10: 107 a second), and about 89 a second reach the
      computer (342 MB a second). The steps of 18 and 19 ms are frames lost
      on the way, about one in five. The likely cause is the USB link's
      limit: the probe of 3 December saw the same 89. Whether Revo Scan
      gets more is not known yet. The scanner's rate is now the mean of the
      steps near the commonest one.
    - *The single line, the same evening:* set the same way and kept
      likewise. Every frame was single, 107.5 a second made and about 89
      received. A start "press" came 32 ms after the first frame with nobody
      pressing, likely a frame held from before the stream, so presses in a
      stream's first 300 ms are not told.
    - *So every mode streams*: the start-up cross, parallel, single and
      full-field. The scanner keeps what Revo Scan set, except full-field,
      which it did not keep.
  - **Built, 3 December.** The
    camera reader is its own program, `native/camera-reader/s2c-camera.cpp`
    (built by `scripts/build-camera-reader.mjs`, shipped in
    `resources/camera-reader/`), not part of the graphics card helper, so
    it runs on AMD cards and Linux too. `list` on the scanner gave the eight
    types as recorded. The core (`capture/live.js`) runs it in the mode the
    brand names (`brands/revopoint/camera.js`) and counts frames, the rate,
    frames missed by the scanner's clock and the kinds of line. It keeps a
    preview, and records a few seconds whole into the data folder's
    `recordings/`, with the picture type in a `.raw.json` beside each. The
    bridge serves it (`/api/scanners/<brand>/live…`), and the window shows
    it under "Scan with …" (`app/scannerlive.js`). The reader stops itself
    when no frame comes for 5 s, when its input closes and within 2 s of a
    quit. The service stops it when the view has not been looked at for
    10 s. Tests: `server/test/scanner-live.test.js`, with a fake reader.
  - *Where (as planned):* a camera reader in the existing helper (`native/capture-helper`):
    Media Foundation on Windows, as the probe does; V4L2 on Linux. The
    camera is opened by its device path (its name ends in a newline).
  - *What it does with a frame:* it reads the header (mode, clock, buttons),
    counts a drop by the clock, and keeps 342 MB a second of laser pictures
    out of the service. Only what Y28 to Y31 make of a frame (line centres,
    markers, points), the header and a small preview (400×300 at 10 a
    second) go to the service on the helper's pipe.
  - *Recordings:* short raw recordings of a few seconds feed the `recorded`
    carrier, so Y28 to Y31 and the tests run with no scanner. They are kept
    in the ignored `testdata/capture/` and never committed, since they show
    the room.
  - *Rules:* behind the Revopoint add-on, like everything else. Windows and
    Linux together (decision 6); Linux first on the Steam Deck, where
    CloudClean saw the Y16 types stop after one use.
  - *Who has the scanner:* while Revo Scan runs it holds the cameras, so
    the app says so and waits (Y104). It lets go of the camera as soon as a
    preview or scan stops.
  - *The laser:* in the laser modes, opening the stream is what switches it
    on. So the app opens the stream only while the window shows a preview
    or a scan (Y105). Whether the laser goes out the moment the stream
    closes, or needs a command, is checked first, with you in the room.
- **Y109 · The mode known before opening · Both · S · P1 · nothing sent.**
  - **Built, 3 December:** `likelyMode()` in `brands/revopoint/camera.js`
    opens full-field only for a newest project in full-field at half depth
    (the type seen), and laser otherwise. The window offers either mode by
    name too. A first frame later than 5 s is told as the scanner having
    gone back to its start-up mode.
  - *Why:* the wrong type resets the scanner, so the app must know before
    opening which of the two types the scanner is in.
  - *How:* from the latest Revo Scan project's mode, which the bridge
    already reads (`settings.mode`), or from what you choose in the window.
    The three laser modes share one type and byte 18 tells them apart, so
    only "laser or full-field" must be known.
  - *If unsure:* the laser type is opened. At worst the scanner falls back
    to its start-up cross, the state it powers up in, which is never
    harmful.
- **Y110 · The mode set from the app · Engineer · M · P1 · step 4 of "Next,
  in order"; commands by decision 13.**
  - *What it sends:* modes, exposure and gain, fill light, laser brightness,
    depth range, the start-up after a reset, the laser off. Only commands
    Revo Scan was seen to send, with its values (docs/capture-usb.md, "The
    cold-start session").
  - *Through:* the HID helper already shipped (`s2c-revopoint`), so one
    program owns the channel. Its list of allowed commands holds only what
    Revo Scan was seen to send (decision 13), each written down when first
    tried with what it did, and the never-send list stays out of it for
    good.
  - *Order:* first the laser off, and the stream stopped (`0x483`, sent
    twice already), so that Y105 rests on a command and not only on closing
    the stream.

What the reading gives the items below:

- **Y34**, the buttons: live from Y108, with nothing sent. Built 3
  December: each press is shown in the live view, and the start button
  records 3 s, as the window's Record does. To try on the scanner.
- **Y29**: the cross family of each frame from byte 18, and with it which
  group of `metroExtra.bin` to match against.
- **Y32**, full-field: its depth from the scanner, so it begins at placing
  frames, not at decoding fringes.
- **Y26**: previews and exposure, though exposure waits for Y110.
- **Y27**: the calibration from Revo Scan's latest project (`param/`, as
  route 2 reads it) until Y110 may read it from the scanner.

**When:** Y108 and Y109 are step 1 of "Next, in order" and Y110 its step 4
(decisions 2, 12 and 13, answered 3 December).

*From pictures to points*

- **Y85 · The error budget · Engineer · M · P1.** Before the scanner is
  pointed at a part: made-up camera pictures of spheres, flats and steps,
  drawn through the real calibration, with the true surface known. Each
  step's share of the error measured on them (a line's centre in pixels,
  a point in mm, a marker's centre, the scanner's place), with an
  allowance for each that adds up to the stated figure. A step over its
  allowance is not built on.
- **Y26 · Previews and exposure · Both · M · P1.** The depth cameras and the
  colour camera live; exposure automatic or by hand, laser brightness,
  gain, white balance; the distance bar (200 to 400 mm, green in the
  middle).
- **Y27 · The calibration read and checked · Engineer · M · P1.** The
  factory calibration taken from the scanner, the warm-up timed, the
  temperature watched, and an accuracy check on the board that says pass
  or fail in mm, kept as a dated record. A reminder when the calibration
  is old or the scanner's temperature has moved since. Recalibrating (two
  cameras, light planes) stays in Revo Scan until Y38.
  - **Read, 3 December** (Y111): the calibration in a project's `param`
    folder is the scanner's, copied by Revo Scan at each scan, with its date
    in the laser lines' file. Until step 4 reads it from the scanner, the
    newest project's copy is used and its date shown.
- **Y28 · Laser lines found · Engineer · L · P1.** Each line's centre in
  each camera to a fraction of a pixel, on the graphics card (Y55), at the
  scanner's full rate, on shiny and dark surfaces alike.
- **Y29 · Lines matched and measured · Engineer · XL · P1.** Which line in
  the left picture is which in the right: 34 crossing, 15 parallel, or one;
  then each point in space from the two. This is the heart of it and the
  least certain item in the plan.
  - **Found, 3 December** (Y111): the scanner's calibration holds, for
    every line, a curve saying where a point seen in one camera lies in the
    other, both ways round. So "which line is which" is a look-up along at
    most 17 curves (15 for parallel), checked the other way round, with the
    frame's own byte 18 saying which family to use. Revo Scan's own points
    fit these curves to half a pixel, and a first try on real pictures
    found the partners with them (Y106). What is left is doing it to the
    scanner's accuracy, at 89 frames a second, on poor surfaces: the size
    stays XL until step 3 is through.
- **Y30 · Markers and where the scanner is · Engineer · L · P1.** The
  dots found in both cameras at their own brightness, apart from the laser
  lines, placed in space, and each frame placed by them: on the fly, or
  against global markers scanned first (the two-step scan). Counters per
  frame and in all; the list saved and read as `.mkf` and PLY. The base
  that the tracking items below build on.
- **Y31 · The cloud growing live · Both · L · P1.** Points drawn as they
  are scanned, coloured by coverage; the target point distance changed
  while scanning; pause and resume; undo and redo of any stretch of
  frames, in every mode; single shots; finish, and resume after finishing.
  - **One scan, all three kinds of line** (your word of 3 December:
    "parallel, single and cross can be mixed in one scan and actively
    switched between"). The kind is changed while the scan runs, from the
    window or the scanner's buttons, with no stop and no new scan. Each
    frame says which kind it is (byte 18), so each is worked out with its
    own lines and all go into one cloud on one set of markers. Revo Scan
    changes the kind with a few commands and no restart of the stream
    (docs/capture-usb.md), so nothing has to pause. One of your saved scans
    holds 2,858 cross, 2,093 parallel and 1,342 single-line frames.

*Tracking that holds, and mends itself*

Built in this order, straight after Y30, before any other scanning mode.

- **Y59 · The tracking bench · Engineer · L · P1.** Before the tracker:
  recorded scans made badly on purpose (a hand over the cameras, a fast
  sweep, out of range, a pause, a marker moved, look-alike layouts, the
  part turned over, frames dropped at random) and made-up ones where every
  frame's true place is known. Its figures are the bar above; every
  tracking item is accepted on them.
  - **Built 3 December** (fede40b): `server/src/capture/trackbench.js`,
    `scripts/tracking-bench.mjs` and the spoils clean, half-dropped,
    hand, fast-sweep, pause, moved-dot and resume, on every saved Revo
    Scan project with markers, Revo Scan's stored poses as the truth.
  - **Run on every scan, 4 and 5 December** (cc9dd73, 2464ddf, 39c2736,
    with the reader made to open six more projects, 4ad10d4): 58 scans
    with markers. Clean, 109,473 of 113,658 frames placed (96.3%), at 0.3
    to 5.8 ms a frame; half dropped 54,387 of 57,210; picked up from the
    map alone 56,024 of 56,837; a knocked dot named in 57 of 58. Of 196
    clean frames more than 1 mm from Revo Scan's, the frames' laser
    points call 120 Revo Scan's error, 13 ours, and leave 63 unsure.
  - *What the bench had to learn.*
    - Revo Scan's stored places are not the truth at a tenth of a mm. On
      3c369296 its own places fit its own map to 0.14 mm (rms), ours fit
      ours to 0.09.
    - Revo Scan's places also jump, 44 to 438 mm away and back, between
      frames ours holds within a mm. Such a frame is marked as theirs.
    - A scan's world is anchored on its first frame, so the whole of it
      can sit one rigid move off Revo Scan's (0.33 mm on 34cf221e). That
      move is fitted, leaving out frames far off, and taken out first.
    - The laser points judge by each point's distance to the plane
      through its neighbours. A share of points within 0.2 mm only
      measured how far apart the points were. With the planes, 42 of
      e1f6f02a's 46 frames "apart" are Revo Scan's.
    - The points cannot judge a block. The surface is drawn by Revo
      Scan's places of the frames around, so inside a block apart it
      sides with them. 3c369296 with a pause showed it: 940 frames "ours"
      were the half before the pause, which holds together and fits Revo
      Scan's within 0.09 mm on its own. Its two halves meet Revo Scan's
      with moves half a degree apart, 1.6 mm at the far frames.
      A frame among wrong neighbours (four in five within 30) is now "in a
      block". For a pause, the seam where the two sides meet is measured,
      each set of places against a surface drawn by its own (9e82a01).
      Over the 56 scans whose sides meet, ours meet as closely as Revo
      Scan's (median 0.001 mm further apart). The worst are ec3c6def
      (0.11 mm, no frame apart) and 3c369296 (0.08).
  - *What the tracker had to learn.*
    - On some scans about 15% of the dots sit on something moving 0.2
      to 0.5 mm a frame: a second body. In the map they gave look-alikes,
      wrong finds and 8 to 12 s a frame (e5e35d26). A new dot now joins
      only after the scanner has moved 5 mm as the dot sees it and four
      frames have passed, the dot staying within 0.6 mm.
    - Travel measured at the scanner's centre missed a scanner turning
      on the spot (34cf221e with half its frames dropped placed 14 of
      1,508). It is measured in the camera's view now.
    - A place found from four dots may lie 60 mm from the last, and 15
      mm more for each frame missed, up to 150.
    - That wait cost a sparse scan its map. 0dc4fe29 sees four to seven
      dots and moves 1 to 2 mm a frame, so its first dots left the view
      before any new one could join, and it placed 6 of 1,692 frames. When
      the map's own dots are too few to hold a place, new dots seen three
      times without straying may now help, beside at least two of the
      map's. A place found from nothing still uses the map's alone.
      0dc4fe29 is back to 796, and no scan places fewer frames.
    - Dots met again 0.8 to 1.3 mm off joined the map a second time
      beside their old places (three such twins on 3c369296). They were
      not drift: Revo Scan's places split the same dots, 0.73 to 0.87 mm,
      while the frames' other dots agree with the old map. The dots moved,
      by less than the 1.5 mm at which one is named knocked. When a new dot
      joins with an old one within 2.5 mm that no frame saw beside it, the
      old one now leaves the map and is named moved, with how far; a dot
      that keeps moving is one event that follows it (ae205ff5: 47 dots on
      something sliding, up to 20 mm). Making the two one and solving the
      map was tried first and left them 1.3 mm apart. Places are unchanged
      on the 58 scans (a1ed433).
    - adf9b15e refused six frames as look-alikes. Its dots repeat under a
      quarter turn, and a place 98 mm away took six of seven dots 0.24 to
      0.36 mm off, beside the true place's seven at 0.01 to 0.15. Only the
      count of dots was compared. A second place is now a rival only when
      it fits nearly as well (2.5 times, or 0.12 mm); a regular layout,
      both fitting to noise, is still refused. 39 more frames placed on
      the 58 scans, none apart (5a763b5).
    - Three of the map's dots beside new ones may hold a place frame to
      frame when asked (thinHold, bench --thin): adf9b15e was lost 49
      frames seeing three known and three new. Off by default: it placed
      2,154 more frames, a tenth more than 1 mm from Revo Scan's (mostly
      theirs by the laser points, five more ours on clean), against 0.2%
      of the rest (08e0d98). Left off (user, 5 December).
    - f5b05836, picked up from Revo Scan's map, moves 8 to 58 mm between
      frames, too far to hold, so each is found from nothing; 24 frames
      saw four dots laid out as four others 351 mm away and were refused.
      A look-alike is now tried again among places within reach of where
      the scanner was placed in the last three frames, and the one there
      taken when no other there fits as well. Look-alikes on the bench
      went from 29 to 3, 26 frames more placed. Revo Scan's own places at
      the end of that scan jump to the look-alike layout (37b420b).
    - Of the 13 clean frames the laser points called ours, a few-dot fit
      with one map dot a third of a millimetre off made three. 2e8df7b4
      held two frames on seven and eight dots, one 0.37 to 0.46 off, 0.8
      to 1.8 mm from where the others and our own neighbours' laser points
      put them; on 0d749793 the true place, five dots with one 0.35 off,
      failed the fit limit and four dots fitting by chance 2.2 mm away were
      taken. A loose fit is now tried without each dot left 0.25 mm off,
      and the dot left out when the rest fit within 0.1 mm. Not when the
      place then moves further from where the motion says: twice the dot
      out was the furthest from the camera and the near ones tilted (on
      2e8df7b4 it was the far one, and the motion told them apart). Clean
      frames ours wrong 13 to 10, 89 more placed; 93 to 79 over all
      spoils (7f7c2d0). Bench --detail prints each wrong frame (71f02af).
  - *Open.*
    - 0dc4fe29 and 3aed2317 with half their frames dropped place none
      (four or five dots, gaps of 60 mm). Markers alone cannot place
      those frames; it needs the laser surface as well (Y69).
    - 3c369296 with a pause: the two halves are turned half a degree
      against each other beside Revo Scan's. The dots both halves see agree
      within 0.09 mm by our places, and within 0.10 by Revo Scan's, whose
      dots elsewhere disagree by 0.26 to 0.36 mm between parts of the scan.
      The seam favours Revo Scan's: 0.16 mm by ours, 0.08 by theirs (0.13
      by ours without the pause). The place found after the pause matched
      four dots within 0.07 mm; clean tracking at that frame is 0.2 to
      0.55 mm off the same dots. Markers alone cannot settle half a degree
      here; the ball bars (Y90) or the laser surface (Y69) can.
    - The 10 clean frames still ours as tracked. With the map solved at
      the end and the frames paired again (Y64, ba29778), 8 are mended:
      28772269 frame 5, 476be7da 422 and adf9b15e 1572 (each within 0.06
      mm of Revo Scan's), 3c369296's four (its early drift; none apart),
      and 2e8df7b4 2049. Left: 2e8df7b4 frames 110 and 2305. On the solved
      map our place fits their dots within 0.06 and 0.12 mm, Revo Scan's
      leaves them 0.12 to 0.28 off; only the laser points side with Revo
      Scan's, so markers alone cannot settle them (Y69). Two 2e8df7b4
      frames already apart (131, 1242), unsure as tracked, are judged ours
      once solved.
    - 12a751e2 frame 1650 (hand and resume only), new with 7f7c2d0: the
      true place took all six dots but fitted at 0.304 mm, just over the
      limit, two map dots there 0.4 and 0.6 off. Found from nothing, five
      were fitted, one left out of line, and the four left put the sixth
      1.33 mm from its map dot: a place 1.2 mm off, which then made a
      second map dot for the sixth, so solving did not mend it. A dot the
      trim leaves out now counts as a near miss when a place is found
      from nothing. The frame is left unplaced; over the bench nothing
      else moved but 3aed2317 resume, two of 31 frames unplaced, none of
      them apart before.
- **Y60 · Finds itself anywhere · Engineer · L · P1.** The marker map's
  fingerprints: from any four dots seen before, the scanner's place in
  one frame, with nothing known beforehand. Used at the start of every
  resume and after every loss.
- **Y61 · Never the wrong place · Engineer · M · P1.** A found place is
  held only when further markers agree with it and the frame's points do
  not pass through surface already scanned. Two places that fit equally
  are both refused, and the window says which dots look alike.
- **Y62 · Frames that wait · Engineer · L · P1.** Frames that cannot be
  placed are kept, not fused: as islands where they hold together, each
  joined to the rest when a frame sees both. What never joins is listed
  at the end, not thrown away.
- **Y63 · Mending afterwards · Both · L · P1.** The background pass: every
  frame checked again against the solved map and the surface, placed
  again or set aside, each as a step in the list. A slider through the
  scan in time shows where it happened.
- **Y64 · The map solved as it grows · Engineer · L · P1.** The markers'
  places solved together, again and again in the background, so error
  does not pile up along the scan; a loop closed when its ends meet; the
  cloud redrawn as the map moves. With global markers scanned first, the
  map is fixed from the start.
  - **Built 5 December** (0dd38ec): `server/src/capture/mapsolve.js`
    solves every placed frame's place and every dot's together from the
    sightings. It uses Gauss-Newton, with the places taken out frame by
    frame so that a system in the dots alone is left, and weighs far-off
    sightings down. The first frame is held, or a global map's dots.
    `tracker.solve()` moves the map's dots and hands back every frame's
    solved place, for the cloud to be drawn again.
    - Exact sightings come back to 1e-14 in five rounds.
    - On the 58 real scans, solved at the end in up to 3.4 s, the places
      come closer to Revo Scan's: the median on 42 (further on 1), the
      95% figure on 45 (further on 3).
    - On a made-up ring whose ends meet with a 2 mm seam, the 95% figure
      goes from 2.1 to 0.6 mm.
    - The cloud is no crisper on the real scans tried. Their maps barely
      drift: each dot is seen in many frames, and the tracker averages
      it.
  - **Paired again, 6 December** (ba29778). The solve held each frame to
    the dots it was placed on. A frame placed on part of its dots while
    the map was young stayed where those put it: 28772269 frame 5, on four
    of seven dots of a map five frames old, sat 1.4 mm off, though on the
    solved map six of its dots fit Revo Scan's place within 0.07 mm. After
    the solve each frame's dots are now paired again on the solved map,
    and the map solved once more when that pairs more
    (`solve({ again: false })` solves once).
    - Clean frames judged ours by the laser points, on the 58 scans: 10
      as tracked, 10 solved once, 6 solved now, all on 2e8df7b4. Moved-dot
      15 solved once to 10, hand 10 to 7, fast-sweep 9 to 5.
    - The median scan's 95% figure: 0.086 mm tracked, 0.062 solved once,
      0.057 now.
    - The bench's `--solve` judges the solved places too, and with
      `--detail` says where each wrong frame's solved place lands;
      `--solve-once` for the single solve.
  - *Not done.*
    - Solving while scanning (`solveEvery`) is there but off: on made-up
      scans it made the places as tracked worse, and why is not yet
      understood.
    - A narrow strip cannot pin its own bend. Solved from the true
      places, a strip seen 120 mm at a time still sits a millimetre off,
      so it is held to drift from its first frame, not after a rigid fit.
- **Y65 · Smooth in the hand · Both · M · P1.** The next place predicted
  from the motion so far (and from the scanner's motion sensor, if it has
  one: Y3); frames placed by their time stamps, so dropped ones only widen
  the search; the view on a smoothed pose; the delay from picture to
  screen measured and shown.
- **Y66 · The marker layout checked · Both · M · P1.** After the first
  pass over the dots, and all the while: rows and look-alike groups, dots
  too close, stretches with too few, each shown on the part with what to
  do. Each marker coloured by how well it is seen, and at what angle it
  stops being seen.
  - **Built, 6 December** (`capture/layout.js`, d4b5b5a; in the window,
    702760e). On a saved scan, "Check its markers" under its row; with
    a bare layout (a plan, a mat measured once), each dot's view is the
    dots within 100 mm. What it finds:
    - *Look-alikes*, by the tracker's own test (`placesFor`,
      `lookAlike`, split out of `findAnywhere` unchanged), on the view
      seeing fewest dots around each dot: f5b05836's four dots laid out
      as four others 351 mm away, the look-alike the bench refused.
    - *Rows*: a view's dots within 2 mm of a line over 20 mm.
    - *Too close*: map dots nearer than a marker is wide (6 mm). Never
      seen together in a frame, they are one marker listed twice:
      2e8df7b4 has five, 3.9 to 5.9 mm apart.
    - *Too few*: stretches of 20 frames or more seeing under five dots,
      with where one more dot goes.
    - *Each marker*, against the scan's others: how often it was read
      when due (inside the view, facing the camera, two of its
      neighbours seen), and how far its sightings scatter. Revo Scan's
      marker normals point toward the camera; dots are read up to about
      60° from facing on every project.
  - Over 50 projects: 6 look-alikes, 4 rows, 35 pairs too close, 253
    thin stretches; 4.3 s at most (9ba8671d, 244 markers, 8,991 frames).
  - **Shown on the part, 6 December** (`app/markerview.js`, 354c07f).
    "Show on the part" under the check opens the scan's points (thinned
    to 300,000) with each marker coloured by its grade, and each finding
    numbered where it is: its dots ringed, a look-alike's dashed line to
    its twin group, a row's line, a blue cross where one more marker
    goes. A finding picked is flown to and the others' marks hidden.
    Tried on 9ba8671d (7 stretches) and bc136d37 (two look-alikes, 29
    findings). A shaded sphere for a thin stretch was tried and dropped:
    a view's dots spread 100 mm, and it covered the part.
  - *Left:* checked while scanning, on the tracker's own map, once route
    3 scans. The 3D view turns with the mouse as the CAD program chosen
    in Settings (`navmouse.js`, shared with the results page's view);
    the view keys are not offered in it.
- **Y67 · A moved marker, a slipped part · Both · M · P2.** A dot that no
  longer fits the others is taken out of the map and named. Several
  moving together mean the part moved: a new piece starts, and is joined
  by shape (K25).
- **Y68 · Pause, resume, turn the part over · Both · M · P1.** Resuming
  after a pause, after finishing, on another day, or after the program
  was closed is the same finding-itself (Y60). A part turned over is a
  new piece in the same scan, joined by three shared markers or by shape,
  while scanning.
- **Y69 · Where shape does not hold the pose · Engineer · L · P2.** In
  full-field: the app works out, frame by frame, which directions the
  part's shape pins down. On a flat, a tube or a ball it says so, uses
  markers and shape together, and shows where a marker is needed, where
  other programs slide. Laser scanning with no markers at all (Creality's
  Raptor does it) is looked at after this, not promised.
- **Y70 · The turntable tracked · Both · M · P2.** The table's two axes found
  once, the one it turns about and the one it tilts about; only what moves
  with the table counts, so a still background cannot mislead; a part that
  slips is caught as in Y67. The angles the table itself reports (Y101) help
  the search; the markers decide.

*The rest of Revo Scan's scanning*

All of these are first priority since 3 December, by your word that day: "I
need it to be feature complete". They still come after the first cross scan
and tracking, in the order under "Next, in order".

- **Y32 · Full-field scanning · Both · XL · P1 (was P2).** The 62-line structured
  light, continuous or single shot, placed by the part's shape where there
  are no markers.
  - **Found 3 December:** in full-field the scanner sends its own depth map
    with every frame (800 × 600, 0.01 mm, 7.8 a second), beside four camera
    pictures. So this item begins at placing depth frames, which route 2
    already does for Revo Scan's saved ones, not at reading fringes. Its
    size stays XL until tried: the half-size depth frames in your saved
    projects did not agree on Revo Scan's stored poses (Y6), so the placing
    is ours to do.
- **Y33 · The turntable scan · Both · L · P1 (was P2).** On the table connected in
  Y101, by the programme of Y102: a scan that runs itself round the part, in
  steady turns or stop by stop with a shot at each; several exposures per stop
  on shiny parts (the Ultra's HDR); start and pause from the scanner's buttons
  moving the table too, as in Revo Scan.
  - **Still to find:** what "Turntable HDR", new in Revo Scan 6.4.5 for the
    Ultra, sends. It was not switched on in the sessions recorded so far,
    and the HDR registers others name were never seen. One short recorded
    session in turntable mode with HDR on settles it.
- **Y34 · The scanner's buttons · Simple · S · P1 (was P2).** Start and pause on the
  back, plus and minus for the line type.
  - **The reader, done 3 December; live with route 3.** The buttons come in
    each depth frame's header, with nothing sent (docs/capture-usb.md):
    `brands/revopoint/buttons.js` turns the headers into presses, and was
    checked against the recorded presses (start, plus, mode and minus, each
    counted right). It cannot be live until the app streams the depth camera
    itself, because Revo Scan holds the camera while it runs.
- **Y35 · Accuracy and surface settings · Both · M · P1 (was P2).** High accuracy
  and high speed; normal, black, shiny metal: each a set of exposure and
  line-finding numbers found by trial on Y8's parts.
- **Y36 · Base and range while scanning · Both · S · P1 (was P2).** The table plane
  left out as it is scanned and the depth range clipped, with the
  cleanup's own base finding (K8).
- **Y37 · Colour · Both · M · P1 (was P3).** The colour camera's picture onto the
  points. Texture maps stay out.
  - **Known, 3 December:** Revopoint offers colour on the Ultra in turntable
    mode, and since a firmware of June 2026 in marker mode. What Revo Scan
    sends for it in turntable mode was recorded (property 10, `SetCmd s
    0x104`, white balance as property 116); the colour camera's lens and
    place are in the calibration (Y111). Marker-mode colour is still to be
    recorded.
- **Y38 · Calibrating here · Engineer · XL · P1.** The board's own
  values read from its code; the two cameras and the laser planes
  calibrated in five poses each, guided on the screen; the temperature
  recorded; the residuals shown; and the accuracy check (Y86) run before
  and after, so a calibration that made things worse is seen and can be
  gone back from. Kept on this computer per scanner, never written into
  the scanner. Until it meets the bar: calibrate in Revo Scan, and the
  app reads the result (Y27).
  - **What Revopoint's own calibration does** (its manual, read 3 December):
    ten minutes' warm-up; the code on the board's back read by the scanner
    at 25 to 30 cm (it holds the board's measured values, and can be
    skipped); an accuracy check at 30 cm; if that fails, the two cameras in
    five positions (flat, tilted left, right, forward and back, up to 30°,
    at heights of 21 to 40 cm); then the light planes in the same five (at
    26 and 33 cm); a check; and the result saved into the scanner. It warns
    when the scanner is more than 2 °C from the temperature it was
    calibrated at.
  - **The board:** glass, 350 × 210 × 5 mm as sold separately, a grid of
    small dots with larger ringed, coded ones, and the code on the back.
    Revopoint publishes neither the grid's measure nor how flat it is. So
    the dots' places come from the board's own code where it can be read,
    and otherwise from the grid measured in the scanner's pictures with the
    calibration it has now (Y114).
  - **How ours goes, built in four steps, each checked before the next:**
    1. *The accuracy check* (with Y27 and Y86): the board flat at 30 cm,
       its dots' spacing and its flatness measured, pass or fail in mm.
       Works with the scanner's own calibration, so it comes first.
    2. *The two cameras:* the evenly lit pictures (no laser), the dots
       found in both, five positions and more if wanted; lens, rotation
       and distance solved; the fit shown per position.
    3. *The laser lines:* the laser on the board in the same positions;
       each line's plane fitted (Y111 found them flat to 0.02 mm), then
       written in the form the scanner's own file uses, so Y29 reads
       either.
    4. *The proof:* the accuracy check before and after, and Revo Scan's
       own points of the same scene laid over ours.
  - **Kept on this computer**, per scanner, dated, with the temperature;
    any earlier one can be gone back to, the scanner's own included.
    Nothing is written into the scanner, so Revo Scan is untouched.
  - **From others' notes, read 3 December, none of it checked here:**
    - *The board* is said to be 13 × 13 coded cells of 20 mm (from someone
      taking Revopoint's program apart: to be measured on yours, not
      trusted).
    - *The scanner keeps a backup of its calibration,* by the list of
      commands in Revopoint's own published SDK header, with a command to
      restore it. So a calibration in Revo Scan may not be final; where the
      backup lies and whether Revo Scan offers the restore is not known.
    - *The laser lines' file comes in two forms:* the factory's, with one
      curve a line, and the form written by a calibration in the program,
      with five. Yours is the second, of 18 November.
    - *Another program* (closed, for the MetroY Pro) calibrates the laser
      lines from the board itself, once a mode: it can be done.
- **Y114 · The board known · Engineer · M · P1 · needs Y112's pictures.**
  The board's dots found in a picture to a fraction of a pixel, the coded
  ones read so the board's position is known from any part of it, and the
  code on its back read for its values. Until that code is understood the
  grid is measured through the scanner's present calibration, which makes
  ours no better than the scanner's own to start from; the bars (Y90) then
  say which is right.
- **Y39 · Scan settings kept · Both · S · P1 (was P2).** Mode, exposure, distances
  and the cleanup preset saved under a name, per scanner, as Revo Scan's
  templates.
- **Y40 · Firmware · Both · S · P1.** The version shown, and a note when
  Revopoint has a newer one. This app never writes firmware; updating stays
  with Revo Scan.

*Wanted in other programs*

From the table further down. Each needs the scanner driven, but for the
second half of Y78 and for Y83.

- **Y72 · Nothing lost · Both · M · P1.** Frames written to disk as they come,
  with no cap on their number. A crash, a pulled cable or a power cut loses
  nothing: the scan opens again where it stopped and resumes (Y68). The
  computer is kept awake while a scan runs.
- **Y99 · Disk and passwords kept in hand · Both · S · P1.** Recorded frames
  are large: Revo Scan's own, for 73 scans, take 11.8 GB here. The frames of
  Y72 are packed without loss, their folder and its size are shown, and a
  limit can be set. When it is reached the app asks which scans' frames to let
  go, oldest first, and never clears by itself. A scan whose frames are gone
  keeps its cloud and says it can no longer be fused afresh. The Wi-Fi
  password of Y24 is kept in Windows' own credential store, never in a
  settings file, a log or a fault report (Y97).
- **Y73 · Enough here, more there · Both · M · P1.** The growing cloud
  coloured by whether it has enough data for the point distance asked,
  and by how squarely it was seen; holes and thin places hinted while
  the scanner is still in the hand; "enough" shown so nothing is scanned
  three times over.
- **Y74 · Finer in a marked place · Both · M · P2.** Pause, mark a
  region, scan it again finer: one cloud, 0.3 mm overall and 0.05 mm
  where it matters. With the frames kept (Y19) the point distance can
  also be changed after scanning, with no rescan.
- **Y75 · Dark and shiny together · Both · L · P2.** Exposures alternated
  frame by frame and merged, in the laser modes too; a false-colour
  picture of what is over- and under-exposed; a suggested brightness;
  laser brightness and exposure set apart.
- **Y76 · Sound and voice · Simple · S · P2.** Tones or spoken words for
  too near, too far, slower, lost, found, enough here. Eyes stay on the
  part.
- **Y77 · Cut and clean while paused · Both · M · P2.** A cutting plane
  set from three points or three markers, or a box; a hand or a clamp
  lassoed away with the cleanup's own tools; then scanning goes on, and
  what lies beyond the plane is left out from then.
- **Y78 · Against the CAD part · Both · L · P2.** A STEP loaded before
  scanning: the scan is fitted to it after the first sweep and coloured
  by deviation as it grows, and the CAD faces not yet seen are shown, so
  scanning stops when the part is covered and judged. For the bridge,
  the same after each scan lands: "faces 12 to 15 have not been seen".
  - **The bridge's half, built 24 December** (`capture/seen.js` and
    `seenkept.js`, `public/app/scanseen.js`). Under "Scan with Revo Scan",
    *Which faces of a CAD part are not seen yet…* takes its STEP (Engineer; in
    Simple the STEP picked to check against is used, with nothing more
    asked). Each scan that lands is laid on it by shape, and the faces under
    20 % seen, or under 70 %, are named and shown on the scan. What any scan
    since the STEP was given saw counts. A part that looks the same turned
    round is said to, and a scan that lies on it over less than 60 % is
    refused.
  - **Measured** on the M12 charger's scan and its engineer's STEP (98
    faces): whole, every face seen, 0.022 mm RMS; the half of it that faces
    up alone laid within 0.013 mm of the same place, 93 % seen, seven faces
    named. 7 s on a loaded computer. **Not tried:** a scan from the scanner
    against its own CAD part (none is here). A scan with much table in it is
    refused: take the table away in the scanner's program first. The face
    numbers are the STEP's own order.
- **Y79 · Keys, choices and manners · Both · M · P2.** The scanner's
  buttons set to taste, the turntable and "finish" among them; keyboard
  and macro-pad keys for exposure, start and pause; every choice
  remembered per scanner and per project; the laser off when idle; the
  turntable never moving outside its own mode.
- **Y80 · Global markers looked after · Engineer · S · P2.** A marker
  deleted, the origin set on the marker frame, a mat or a fixture's
  markers kept by name and reused in later scans.
  - **Built 24 December** (`server/src/capture/markerframes.js`,
    `public/app/markerframes.js`). *Keep its markers…* under a scan keeps the
    markers it was made on, or its project's own global-marker frame, under a
    name. In 3D a marker is picked and taken away, or made the origin, the one
    along X, or a third in the flat. A scan taken to clean whose markers lie
    on a kept frame, six at least, begins in that frame's coordinates, and
    several scans of one part are placed through it. The report names the
    frame. A frame the program measured for the project goes first.
  - Tested on made markers, and in the app with one real scan: its 37 markers
    kept, the origin set, one taken away, and the same scan taken to clean
    placed by the other 36. A second scan of the same mat has not been tried.
  - **A scan taken to model, 24 December**: the copy in its job is moved into
    the frame's coordinates before anything reads it, its points and normals
    where they stand in the file (`movePly`), Revo Scan's own file as it was.
    The part is still built on its own axes; with "Keep the scanner's
    coordinates" its STEP, STL and 3MF lie in the fixture's. A scan to check
    is laid on its CAD part instead, and one that is no binary PLY is left as
    it is, which the log says. Pieces to model are placed by their markers' pairs and
    not moved as a whole: that would take the pairs in the frame's coordinates
    too. Tested on made markers; the
    moving itself on copies of 14 of Revo Scan's own files, right to 0.00004 mm
    (548,000 points in a quarter of a second). Not run through to a part.
- **Y81 · Large parts · Engineer · XL · P3.** Coded targets and a scale bar
  photographed with the scanner's own cameras, for a frame that holds over
  metres. The calibration bars of Y90 serve as the scale bars, each as good as
  the way its length was given.
- **Y82 · Edges and holes of sheet metal · Engineer · XL · P3.** A cut
  edge or a punched hole measured from the camera pictures, where a
  laser line rounds it off. Scantech and Shining sell this as a module.
- **Y83 · A queue of scans · Both · S · P2.** Several scans taken one
  after another, each processed behind the next, on the job queue the
  app has.
  - **Built 24 December** (`server/src/capture/takeline.js`,
    `public/app/scanners.js`). After "Scan with Revo Scan", *Keep taking
    scans* (both levels): every next scan is taken in as it lands, for what
    the press said, until *Stop waiting*. The window stays behind Revo Scan
    and only says what it took. Copies, and fusions from frames, stand in a
    line, one at a time; each job then waits in the app's queue, which can be
    held for the night as ever. The mesh made of a cloud taken already is
    passed over. Scans made before are ticked and taken with *Each a part of
    its own* (Engineer).
  - To check against a part in Simple, each scan is held to the STEP picked at
    the press, by the window, which has to stay open. In Engineer a check of
    several goes by a measuring plan (Y49). What is still in line when the app
    stops is not taken; it stays in Revo Scan's projects.
  - Tested on a made-up brand. **Not tried** with the scanner.

### Phase 4 · One flow

- **Y41 · From scanner to part in Simple · Simple · M · P1 · done 3 December
  (Revo Scan's half; "here" waits for route 3).** One button:
  scan (in Revo Scan, or here), and the app cleans, meshes and models or
  inspects by the choices already made, asking at most one question.
  - **Built** on Y12's button. In Simple, "Scan with Revo Scan" is pressed
    whole (`POST /api/scanners/<id>/scan` with `whole: true`): the next scan
    fused there, cloud or mesh, is taken straight in whatever "When the scan
    you are waiting for is ready" says. To make a part, the job is cleaned
    before it is modelled (`job.cleanFirst`, the same pass as Settings'
    "clean before modelling", `cloud/beforerun.js`), and a cloud is meshed
    by the run as any dropped cloud is. To clean, it goes in to clean with the
    preset chosen. In Engineer the button stays as Y12 left it.
  - **The one question** is the STEP, to check against a part: picked at the
    press, held by the window, and sent with the scan when it lands (as
    "Inspect it" does). If the window is reloaded meanwhile, the scan is only
    brought forward and "Inspect it" asks again.
  - **Tested** in `test/revo.test.js` (a cloud taken straight in to model and
    marked to clean first under "offer"; whole to inspect, only brought
    forward) and `test/beforerun.test.js` (the job field). Not tried with the
    scanner.
- **Y42 · Advice before the scanner is put down · Both · M · P2.** While the
  cloud grows (route 3) or as each scan lands (the bridge): "the underside
  has not been seen", "this face reads noisy: shiny? try the spray", "these
  holes are deeper than the cross lines reach: single line". B5's advice,
  moved to where it can still be acted on.
  - **The bridge's half, built 24 December** (`capture/seen.js`). Each fused
    cloud that lands is read in a worker and what it lacks is said, under its
    row and as a notice; *What is still missing?* asks it of any scan listed.
    A side not seen: the areas facing each way cancel out on a whole part, so
    what is left over is the opening, its size and its direction. A noisy
    face: how far points lie from a curved surface through their neighbours,
    patch by patch. A hole whose wall was seen but neither floor nor rim at
    its end, unless it ends on the side not seen.
  - **Looked at** on 24 of the projects here (read only), 1 to 6 s each on a
    free computer: 21 have a side not seen, seven a noisy face, no hole was
    called too deep. Whether each is right was not checked against the parts.
    Two openings facing each other cancel out and are not told; holes need a
    wall seen most of the way round; a scan whose points do not say which way
    they face is told nothing.
- **Y91 · Scan again where the model asks · Both · L · P1.** The step back
  that only one program can take. When the part is modelled and reviewed
  against the scan, each place where the two disagree is sorted: the scan is
  thin, noisy or missing there, or the model is wrong there. The first kind is
  shown on the part as "scan this again", with the side to scan it from and
  the mode that suits it. With the bridge, the next scan of the part that
  lands is joined to the first by its markers or its shape (Y14) and only
  those places are taken from it. Driving the scanner, the scanner finds its
  place on the old scan (Y60) and adds to it. The model is then rebuilt there,
  not from the start. Tried first on scans with a patch cut out on purpose.
  - **Built (24 December)** in `server/src/scanagain.js`, for every scan, from
    a scanner's program or a file. Once a part is measured against its scan, the part's surface with no scan
    near it, or a fifth of the usual points, is gathered into places by the way it
    faces; the walls of a bore are one place. Where the scan shows a surface near it,
    off the part, the model is wrong, not the scan, and nothing is asked. Faces that read
    noisy (B5) are asked for too. The review's places over
    tolerance say which of them are the scan's. "Scan this again", under the scan's checks, lists
    them with the size, the side to scan from and what helps (a single laser line for a
    hole, a light coat of spray for a noisy face); a click turns the part to one.
  - **The next scan** is added as any is (`ROADMAP.md` B8): only what the first
    lacks is taken, and the part is built again only where it shows otherwise.
    Of a part whose sides are alike the scan is laid the way that shows what
    was asked for; before that, a second scan of a plate's patch was laid on the
    other face and refused as showing nothing new. How many of the places it filled is
    said. With an add-on on, "Scan again with …" starts the program and adds its next
    scan to the part by itself (`POST /api/scanners/<brand>/scan` with
    `addTo`).
  - **Measured** with the real engine on a made scan of the bench's plate, a
    16 × 14 mm patch of its top cut out (224 mm²): one place asked for, 216 mm², at its middle,
    from above; after one further made scan none, 2.2 % of the part without a scan
    down to 0.6 %, all of the scan within ±0.1 mm before and after. On made surfaces
    (`test/scanagain.test.js`): a whole scan asks for nothing, nor does a pocket
    the model lacks; the underside, a deep pocket and a thin patch are told as
    they are.
  - **Left:** a noisy face's own points stay in the scan, as the further scan
    only fills what is not there: scan the part anew for those. On a mesh made
    lighter, thin places cannot be told, nor patches under about 5 mm across. The bridge
    half is tested with a made-up brand, not tried with a scanner; no real scan
    and no AI model were tried. The scanner driven (Y60) is set aside.
- **Y103 · The table turned to where the scan is thin · Both · L · P2 · after
  Y102.** After a first round the app works out which tilt and angle would
  show the places still thin or unseen: from the coverage (Y73), from the CAD
  part's faces not yet seen (Y78), or from where the model asks (Y91), and
  turns the table there. Where only turning the part over will do, it says so.
  With the bridge it proposes the next programme as each scan lands. Driving
  the scanner it goes on by itself until the part is covered, and with a
  measuring plan (Y49) each next part in the same fixture is scanned the same
  way. Desk scanners for small parts work like this, and a user on Revopoint's
  forum asks for it for jewellery.
- **Y95 · Where the markers go · Both · M · P2.** Before scanning, from the
  part's size or its STEP: how many dots, how far apart, where raised ones are
  needed, and whether the marker mat or a frame round the part serves better
  than dots on it, shown as a picture to work from. By Y66's rules, so a
  layout made this way passes Y66's check. It serves the bridge too.
  - **Built 24 December** (`server/src/capture/planmarkers.js`,
    `public/app/markerplan.js`, `markerpicture.js`; *Where do the markers go?*
    under the scanner's heading, at both levels, open while a scanner add-on
    is on). The part's three sizes typed in, or its STEP, give the carrier:
    dots on the part itself; a mat round a small one, some dots on blocks
    where the part stands tall; a frame with standing sides round a thin one,
    so that both faces are scanned against the same dots. The dots go where
    the surface is flat and off the edges, uneven, five in every view, and
    the layout is run through Y66's own check until it finds nothing. The
    picture has a drawing a side, at one scale, each dot numbered, and is
    saved as an SVG.
  - Tried on seven sizes from 40 to 500 mm: 10 to 106 dots, nothing found by
    the check, 0.2 to 2.2 s each. A part of 700 × 500 × 400 mm takes 293 dots
    and 11 s, and the check still finds 17 places after two tries. One wanting
    more than about 400 is told how many and how far apart, with no picture.
  - No layout made this way was put on a part and scanned. The sizes that part
    a mat from a frame are this app's own choice, not Revopoint's.
- **Y57 · The cleanup on the card · Engineer · L · P2.** *(Overtaken: `GPU.md`
  phase 3, GP15 to GP18, settled 23 December.)* The cleanup's
  slowest steps moved onto Y55's layer where measuring shows a gain:
  neighbour searches (strays, overlap, smoothing), normals, and the fit of
  one scan onto another, asked of the helper over the pipe. Each keeps its
  processor twin and its figures in `CLEANUP.md` must not move.
- **Y58 · AMD cards, and Intel's if possible · Engineer · L · P1 · tried on
  your Steam Deck.** The same steps for AMD cards, as a third filling of
  Y55's interface, on Windows and Linux, through HIP or Vulkan compute
  (chosen at the start by trying both on the Deck; Vulkan if HIP does not
  run on its chip). Raised from P3 on 3 December: you said it is needed,
  since Revo Scan gives AMD cards nothing for laser modes. Not claimed until
  it is measured on the Deck and held to the processor twin by the same test
  as CUDA. Its speed figures are the Deck's; a desktop AMD card's are
  measured when one is at hand. Intel cards after, only if it can be done.
- **Y43 · For an outside agent · Agent · S · P3.** `scan2cad_scans` and
  `scan2cad_scan` beside the other MCP tools: list what the scanner has made,
  start a turntable scan and wait for it. Forum users ask for this for robot
  arms. The laser comes on only by Y105's rule.
  - **The list, built 24 December** (`scan2cad_scans`, `docs/api/mcp.md`):
    the scans of each scanner add-on that is on, newest first, each with an id.
    `scan2cad_start`, `scan2cad_build` and `scan2cad_clean` take one by that
    id (`scan`), so it comes in with its scanner's settings and calibration as
    from the window, and nothing is written into the scanner's project.
  - **Left:** `scan2cad_scan`, which starts a scan. It needs the scanner
    driven (route 3) and Y105's rule for the laser.
- **Y44 · A phone as a second screen · Simple · M · P3 · not now (decision 5).**
  What Revo Mirror does. The service listens on this computer only, on
  purpose; opening it to the network is a security decision first.
- **Y97 · A fault report to send · Both · S · P2.** When connecting, tracking
  or a scan fails: one file made on request, holding the app's and Revo Scan's
  versions, the scanner's model and firmware, the kind of connection, frame
  rates and losses, the tracking log, the card and its driver, and the last
  errors. No scan data and no serial number unless ticked, never a password,
  and nothing is sent by the app itself: the client sends the file as they
  choose.
  - **Built 24 December** (`server/src/capture/faultreport.js`, *A fault
    report…* under the scanner's heading, at both levels). One plain text
    file: what went wrong in the person's words, the versions (Revo Scan's by
    its newest project), the computer, the card and its driver, whether the
    scanner answers on a cable and how warm it is, the last live view's rate
    and losses, the last errors, and what was noted of the scanner since the
    app was started, the frame checks with it. Scans and CAD parts stand as
    "scan 1" and "part 1"; keys are taken out as in the diagnostics bundle.
    Two ticks, both off: the names with the app's older log, and the serial
    number.
  - The model and the firmware are typed in: this app reads neither. Wi-Fi is
    not told from no scanner at all. The live tracking log waits for the
    tracking of the direct route (Y22). Not tried with a scanner connected.
- **Y98 · The first scan, led · Simple · M · P2.** A walk through a first scan
  in the window: warming up, the markers (Y95), distance and speed, when it is
  enough (Y73), what to do when tracking is lost. It can be practised with no
  scanner, on a recorded scan played back, which also shows the app to a
  client who has no scanner on the desk. In the app's nine languages.
  - **Built 24 December** (`public/firstscan.js`, `public/app/firstscan.js`):
    "Your first scan, step by step", under the scanner's scans. Eight steps:
    warming up, markers (with Y95's window), distance, speed, a place lost and
    found again, when it is enough, turning the part over, and taking it into
    the app. The scan grows as the scanner's cone passes over it, grey, orange
    and green for unseen, thin and enough, with the distance, how much of the
    view was scanned before, and "too near", "too far", "too quick" or "lost".
  - **The recording is made up in code**: a plate with two bosses, scanned
    with each of the usual mistakes once. No real scan is in the repository.
    A scan of the person's own can be played in its place, where Revo Scan
    kept its frames: its points and the path Y71's check gives, only read.
  - The figures are guidance, not measured here: 200 to 400 mm is Revopoint's
    for the MetroY; ten minutes' warm-up, a point seen in 5 frames as enough
    and a view under half known as too quick are this app's own. A real scanner loses
    its place by its markers and the part's shape, which the made-up scan does not model.
  - Tried in the app on the made-up recording and on three real scans of 93 to
    123 frames, read in 4 to 17 seconds. Not tried by someone new to scanning,
    which is REQ-91's test. English only for now, as all new texts are.

### Phase 5 · Measuring, against Revo Measure

Needs no scanner and none of the above. Most items are Banana Scan pull
requests, made under its own rules.

- **Y45 · The four missing tolerances · Engineer · Engine · P1.**
  Straightness, true position, circular run-out and total run-out, beside
  the eight the engine has.
  - **Built 24 December, in the engine** (Banana Scan's pull request 92,
    pinned at `01878ee`) **and offered in Studio** (Engineer: *Dimension* on
    the Reference tab, the engine's own tool). A true position is from up to
    three datums in their order and the place the drawing gives. A run-out or
    a straightness the scan did not show whole is "≥" its value, and inside
    its limit "cannot be told"; every reader of a verdict in the app says so,
    the command line and the agent's tools too.
  - **Held to the truth on a made-up part** (`server/bench/tolerances.mjs`, by
    itself, with the engine built): a hole 0.13 mm out of its place, a seat
    0.05 mm out of true with its journal, a pin bowed 0.08 mm. With no noise:
    position 0.260 (true 0.260), both run-outs 0.100 (0.100), the pin's axis
    0.070 and its lines 0.072 (0.080), a flat face's lines 0.000 (0). With
    0.015 mm of noise: position 0.262, circular run-out 0.173, total 0.181,
    the pin's axis 0.070, its lines 0.120, the flat face's lines 0.086. With
    no noise and the seat seen from one side: "≥ 0.100", not told at a limit
    of 0.15 and a failure at 0.05.
  - **Position and the app's own measuring agree.** *Points and faces* of a
    check reads how far a hole is off its place from the same datums; twice
    that is the position's diameter: 0.262 ± 0.003 beside the engine's 0.262,
    and the hole 16.000 both ways. The app's own stays: it has a ±, which the
    engine's has not. It reads no straightness and no run-out, so nothing
    there is to compare.
  - **The noise is in straightness and run-out:** they are the furthest points
    apart, so a run-out of 0.10 reads 0.18 on that scan and fails a limit of
    0.15 it keeps. Studio says it under the figure. Taking the noise out, or
    giving a ±, is the engine's to do.
  - **Left:** these as items of a check's *Points and faces*, its measuring
    plans, its report and its CSV. A check is measured again in the app, with
    no engine: the engine reads them from fitted elements in an open session,
    so a finished check would have to be opened again at each change, and a
    batch at each part. A position held to a limit needs no engine, for what
    is read is there already; it needs its own item, limit and column. Not
    tried: a real scan. In the page itself only the position was run to its
    answer, by a script pressing the box's buttons.
- **Y46 · Slots · Engineer · Engine · P2.** A slot fitted as one feature,
  with its length, width and centre. **Built 24 December, in the engine**
  (Banana Scan's pull request 96, pinned at `7300ac9`) **and offered in
  Studio** (Engineer, the Reference tab: *Fit a slot*; its length and width in
  *Dimension*), with the engine's virtual caliper (pull request 97) beside it.
  In a check too since 24 December (Y50). Not tried: a real scan.
- **Y47 · RPS and local alignment · Engineer · Engine · P1.** *Merged in
  Banana Scan 24 December, with Y45.* Alignment on
  reference points, circles and spheres with a direction and a weight
  each, and a best fit on chosen features only; alignment onto a
  coordinate system made by hand. The engine has best fit, picked pairs and
  3-2-1.
  - **Built 24 December, in the engine** (pull request 92) **and two of the
    three offered in Studio** (Engineer, the Scan tab): *On reference points*,
    each a fitted ball, circle or point or a place on the scan, with the ways
    it is held and its weight, and how far each is off said after; *Zero, Z
    and X by hand*. On the made-up part of Y45, laid 39 mm askew, three balls
    brought it back to 0.001 mm with 0.015 mm of noise; three balls held along
    Z alone are refused, with what is left free.
  - **Left:** a check's scan laid on reference points or fitted on chosen
    faces alone (`deviation.align`, `placed` and `local`). The app lays a
    check by the best fit and by its three datums (B7), and works out what is
    measured from the first; another way to lie would go through its report,
    its plans and the ± its datums pass on. Not tried: a real scan.
- **Y48 · Deviation at named points · Both · M · P1.** A label by a click,
  by typed coordinates, or from a CSV list of points, each with nominal,
  actual and deviation; and the deviation of chosen CAD faces alone with
  their own tolerance.
  - **Built 3 December, the CSV list** (`server/src/points.js`): a CSV or
    TXT dropped with the scan and the STEP whose header names a point and
    x, y, z (nx, ny, nz and tol if wanted) is read once the scan lies in the
    part's coordinates. Each point: the scan's vertices round it, facing its
    way, fitted with a small plane (the ball widened from 1 mm to 4 mm where
    the scan is thin); the actual point where the line through the nominal
    along its normal meets it; the deviation along the normal, outward +;
    their scatter as how sure. Judged at its own tolerance with the
    scanner's error as the part is (Y89): a point outside fails the part,
    one the error could take either way leaves a pass "cannot be told". The
    inspection PDF and the part's report have a table of them, the record
    the counts, and `<part>_points.csv` beside the report every point with
    its actual place. A CSV with no name column is still a point cloud.
  - **Tested** on made-up vertices (`test/points.test.js`) and the engine's
    answer read in its source.
  - **Built 23 December, the rest** (`server/src/measured.js`,
    `measureset.js`, `measurerun.js`; in the window *Points and faces*, under
    Inspect, Engineer only): a point by a click or by typed coordinates,
    chosen CAD faces with a tolerance of their own, and a size (a round
    face's diameter, two faces' distance or angle) with its limits. One kind
    of record for a clicked, a typed and a listed point, `from` saying which;
    all in the same table of the report and the PDF, in `<part>_points.csv`
    and `<part>_measured.csv`. Everything is read from the files the check
    leaves in the job's folder, without the engine, so the list is changed on
    a finished check and the papers follow. A face is within its tolerance
    where 99 % of the scan on it is. What cannot be read does not fail a
    part checked by hand; in a measuring plan (Y49) it leaves "cannot be
    told". Where the faces of the CAD part cannot be read, the points of a
    list are asked of the engine as before.
  - **Run** once through the engine on the M12 charger case (its CAD mesh as
    the scan, 20 points on it and one in the air): 20 read, all within
    0.005 mm, the one in the air "no scan there"; then in the window a
    clicked and a typed point, a face and a diameter added, one taken off,
    and the PDF's text read. That scan is a CAD mesh: its Ø4 pin reads
    3.972 mm, as its flat facets lie inside the circle, and its ± does not
    say so. **Not tried:** a real scan, a scanner with a check on record, the
    engine's own reading of the points after this change.
- **Y49 · Measuring plans · Both · L · P1.** What was measured on one part
  saved as a plan and run on every next scan of it: from a folder, from the
  Inbox, or as each scan lands from the scanner (Y11), with a stop after a
  count or a time, a history, and what to do with a part that fails. With
  the bridge this is scanner to report with nothing clicked.
  - **Built 24 December** (`server/src/plans.js`, `planruns.js`,
    `planroutes.js`; in the window *Measuring plans*, Engineer only). A plan
    is made of a finished check: its points, faces and sizes with their
    tolerances, the part's own tolerance, the scan's units and spray, the
    alignment (best fit) and a copy of the CAD part, in
    `plans/<id>/plan.json`, with a version that goes up with each change of
    what is measured. The file has places for B7's datums and for commands of
    the engine in order (`calls`); a plan that asks for one this version does
    not know is refused whole, and unknown fields are kept.
  - Run from New scan (the plan chosen, only the scan dropped), from the
    inbox (`Plans/<its name>`, or `{ "plan": "…" }` in a details file), and on
    every scan of a folder, one after another, files only read, until a count,
    a time or Stop. A part that fails, cannot be told or could not be measured:
    go on, stop until a person says so, or copy the scan and its report to a
    folder.
  - A STEP that is not the plan's to the byte stops the run before anything is
    measured, and says so. *Change the CAD part* looks for each face and point
    on the new one, names what is not there and leaves it out only when told
    to. The match is strict (place 0.05 mm, area 1 %, radius 0.005 mm): a face
    the change touched has to be picked again.
  - A line a run in the plan's history: pass, fail or cannot be told, every
    value with its ±, as a list and a CSV. The run's record (Y107) names the plan
    and its version and says when it was changed since.
  - **Run** through the engine on the M12 charger case: by the inbox (stopped
    at a point it could not read), on a folder of two (the same scan passed;
    stretched 1 % in x it failed on three points and was set aside), a changed
    STEP refused, then taken by the plan and run again. **Not tried:** a
    folder run left for hours; a network share; real scans of several parts.
  - **As each scan lands from the scanner, 24 December**
    (`server/src/capture/bridge.js`). With a plan chosen in New scan, "Scan
    with Revo Scan" waits for a scan to be measured by it and takes it
    straight in, *Keep taking scans* does so with every next one, and *Inspect
    it* and *Each a part of its own* on the scans listed ask for no STEP. A
    plan kept with a name takes the scans of that name with no press at all
    (Y16). A plan that stops at a part that does not pass is asked before each
    unasked scan: those behind it are put off, said once, counted under "Scan
    with", and taken in their order once the plan goes on. They are kept only
    while the app runs; after that they stand in Revo Scan's projects as ever.
    Run in the app through the engine on a made-up Revo Scan project of the
    M12 charger case, the plan kept with the name Charger and set to stop: the
    first scan landed and was measured, with its PDF, in 72 seconds with
    nothing clicked (99.6 % within ±0.25 mm, a pass); a second, landed 9
    seconds after, waited for it and then ran by itself (the CAD tessellation
    of 2,592 triangles as a mesh, a fail); a third was taken with *Inspect it*
    and no STEP asked. **Not tried** with the scanner: "Scan with Revo Scan"
    was not pressed, only tested on a made-up brand.
- **Y94 · Each dimension with its own ± · Both · L · P1 · part of it Engine.**
  A hole seen over a quarter of its circle is known worse than one seen all
  round, and Y89 knows only the scanner's error as a whole. Each fitted
  feature gets its own ±, from how many points it has, how they scatter, how
  much of the feature was seen, and the scanner's last check (Y86); a
  dimension's ± follows from its features'. It is shown beside every value and
  on the report, and it is this ± that decides "cannot be told". The fits'
  share is a Banana Scan pull request. Held to the truth on made-up scans: the
  stated ± must cover the true value 95 times in 100.
  - **The app's side built 24 December** (`server/src/featurefit.js`,
    `measured.js`), without the engine: flat and round faces are fitted again
    from the scan's points, and each figure is a weighted sum of those points'
    errors. Its ± puts together the scatter, counted by how far neighbours err
    together; the scanner's error by its last check, tried as a smooth bend at
    five wave lengths and never divided by the number of points; and its scale
    over the length. How much was seen comes out of the weights, with no rule
    for it. Beside every value in the window, the report, the PDF and the CSVs;
    a value within its ± of a limit "cannot be told". With no check of the
    scanner on record its error is not in the ±, and the window says so.
  - **Measured on made-up scans** (`test/coverage.test.js`, seeded, 60 of each
    in the suite, `TRIALS=300` for these): a diameter seen all round 97.7 %,
    over half 96.0, a quarter 98.3, a tenth 95.7; a thickness 98.7, a step 97.7,
    hole to hole 98.7, an angle 98.7; together 97.7 %. The scanner's error left
    out, where there was one, 55.8 %. Points, 360 at each of three seeds: 95.8,
    94.4 and 96.1 %, 95.5 % together, so just at the bar and at one seed under it.
    The first way of reading them, by the patch of 1 mm alone, covered 91.9 %:
    a patch cannot show an error it shares, so the surface 6 mm round it is
    read too.
  - The made-up scanner errs in the way the ± supposes (smooth, as large as its
    check says). **Not shown:** that a real scanner does; that takes a
    reference part measured another way (Y90's bars). Not in the ±: the best
    fit's own error, which moves points and faces but not sizes; the
    facets of a coarse mesh (the Ø4 pin of the M12 charger, a CAD mesh, reads
    3.972 ± 0.002); and tori, which are not offered as sizes.
  - **What an engine change would give.** A fit answers `usedPoints`,
    `regionSize`, `sigma`, `formError`, `residualMin` and `residualMax`, and
    how much was seen only for cylinders, cones (`tubeCoverage`) and tori
    (`spineCoverage`). Not enough: the ± needs, for each fit, the covariance of
    its parameters for a unit error of a point, the points used (or their
    numbers on the scan) with their normals and leftovers, and the coverage for
    planes and balls as well. With those the engine's own dimensions, on
    every kind of feature, take their ± from `spread()` as it is.
  - **The engine's half built 24 December** (pinned at `365280f`):
    `element_evidence` reads all of that for a fitted plane, sphere, cylinder,
    cone, torus or slot: the covariance of its numbers for an error of one of
    each point, the coverage, and, asked for, up to 6000 of its points with
    their numbers on the scan, normals, leftovers and rows. It changes nothing.
    Sigma times the root of the covariance is not the ±, only the least it can
    be: neighbouring points err together, and that formula takes each point's
    error as its own.
  - **The app's use of it built 24 December** (`server/src/trust.js`, by the
    rule of `featurefit.js` as it is). In Studio a fitted element's row has
    its ± beside its Ø, and in its hint the points it rests on, their scatter,
    how much was seen, and the ± of its sizes, its place and its direction. The
    Dimension tool's answer has the dimension's own ±, and a limit that ±
    reaches over "cannot be told". The dimension's formula is worked out here
    too and moved by each number of each fit; where it does not come to the
    engine's value there is no ±. Also none, with the reason said: for what
    rests on typed or picked places, a fit that left points out nearer than
    three times their scatter, a direction laid square to something, a size that
    was given. Forms, positions and run-outs have none: they are extremes of the
    points. An axis, a middle, an offset plane and the mean of planes take
    theirs from what they are made of.
  - **Measured** (`test/trust.test.js`, seeded, 40 of each in the suite;
    `TRIALS=300` for these): diameters 98.3, 97.3 (over half) and 98.3 % (over
    a quarter), a ball 98.3, two faces 96.3, a ball over a face 95.0, hole to
    hole 98.0, a hole over a face 97.3, angles 98.0 to 99.3; together 97.9 %.
    The scanner's error left out, where there was one, 63.7 %. Through the
    engine itself, on four made-up scans of a plate with twelve holes, three of
    them with a check on record: 194 of 196 dimensions held the true value; the
    two outside were a diameter and an angle.
  - **Not in it:** Studio's *Measure* reads the CAD part and not the scan, so it
    has no ±. The caliper has none either (it rests on the highest points). The
    app writes no dimension made in Studio into a report yet; when it does, its
    ± goes with it. That a real scanner errs as the ± supposes is still open.
- **Y92 · Parts of one kind, charted · Both · M · P2 · after Y49.** Y49 runs
  one plan on every next part and keeps a history. Added to it: each dimension
  charted across the parts with its limits, a warning when values drift
  towards a limit before any part fails, the usual capability figures (Cp,
  Cpk) once there are thirty parts, and the lot as CSV. A part is told from
  the next by a typed or scanned number, or counted.
  - **Built (24 December), Engineer only as the plans are:** under *Results*
    in the plan's window, a chart for each named point and size across the
    parts (`server/src/plancharts.js`, `public/app/plancharts.js`), its
    limits across, each value with its own ±, and a mark's shape saying within,
    outside or cannot be told. A face's share within its tolerance is no
    dimension: it is in the CSV only.
  - **Which part:** by its serial number, typed or scanned into the field in
    New scan, given in the scan's details file (the folder run reads one too
    now), or typed on the part after its check; else counted. A part measured
    again under its number counts as it came out last. Only what was measured
    to the same limits, by the same datums and on the same CAD part is one row
    of values; the others are counted and left out.
  - **The drift:** a straight line through the last 8, 12, 18 or 27 parts,
    told where its slope stands clear of the scatter (one side in 10,000) and
    a part would reach its limit, less its own ±, within as many parts more.
    Said once, by the part that brought it: in the window, the activity log
    and the CSV. Made up: of parts drifting 0.001 to 0.004 mm each with a
    scatter of 0.005 to 0.01 mm, 98 to 100 in 100 lots were warned of before
    one was outside ±0.1 mm (86 in 100 with a scatter of 0.02 mm); of steady
    lots of a hundred parts, 1 to 4 in 100 were warned of wrongly, for each
    dimension.
  - **Cp and Cpk from thirty parts on**, from the scatter between neighbouring
    parts, and Ppk from all of it, each with its own ±: what so many parts can
    say of a scatter, and the values' own ± as if it were the same way on every
    part. Made up, 93 to 95 in 100 hold the true figure. Capable is said only
    where both ranges are over 1.33 (the usual figure, a default), not capable
    where one is under it; else it cannot be told, which thirty parts mostly
    leave it at. They take the values to scatter evenly about their mean (a
    normal distribution); whether they do is not checked.
  - **The lot as CSV:** a line a dimension with its figures, then a line a part
    with its values. *Every run as CSV* is as before, with the numbers.
  - **Not tried:** real parts, a run of thirty in the app, a barcode scanner.
    The charts were looked at in a browser with made-up parts, light and dark.
- **Y93 · A repeatability study · Engineer · M · P2 · after Y49.** How far the
  whole chain, scanner, person and app, can be trusted on your own part, not
  on a reference object: the same parts scanned several times by several
  people under one plan, and for each dimension how much of its tolerance the
  scatter takes, split into repeat and person, by the published method (gauge
  R&R). Under a tenth is good; over three tenths is not fit for that
  dimension, and the report says so. Works on scans from any route.
  - **Built 24 December** (`server/src/repeatability.js`, in the plan's
    window, Engineer): *Begin a study*, and every scan the plan measures from
    then on counts, by its serial number and its inspector, until *End the
    study*. For each point and size: how much of its tolerance the repeats, the
    people and both take (six standard deviations over the tolerance, by the
    analysis of variance), and a verdict. Beside it the range the share lies
    in, 95 in 100, which with three people is wide. A scan without a number or
    an inspector is not counted, nor is the same scan measured twice; people
    and parts that do not make a whole table are left out, and the count is
    shown. As a CSV with every run. What the last study found not fit is said
    over the figures in the report and PDF of each part measured after it.
  - **Held to** the worked example of the AIAG manual (ten parts, three
    people, three times): repeat 0.19993, person 0.22684, both 0.30237, part
    1.04233, four groups, as printed. On made-up studies the share found is the one
    put in, and nine ranges in ten hold it.
  - **Not tried:** real people, parts and scans. A dimension with one limit
    has no share. The share is of the tolerance only; that of the parts' own
    spread is in the CSV as standard deviations.
- **Y50 · Features read off the CAD part · Both · M · P2.** *Built 24
  December.* Every plane,
  cylinder, cone, sphere, circle and slot of the STEP offered as a nominal
  feature at once, each measured on the scan.
  - **Built (24 December):** *All features*, beside Point, Faces
    and Size (Engineer), from `featuresOf` in `server/src/measured.js`: a hole
    a kernel wrote in halves is one; a circle is where a cylinder or a cone
    meets a flat face square to it. Each is read by the same fits as the sizes,
    with cones and balls added to them (`featurefit.js`): its diameter (a
    cone: its angle; a flat face: how far it stands off) and how far its place
    is off, each with its own ±, and how it leans. One with too little
    scan says so and gives no figure. + puts one on the list with limits, which
    is what a report and a plan then hold it to; the features themselves pass or
    fail nothing. As a CSV too. At most 300, the largest first.
  - **Slots (built 24 December,** `server/src/slots.js`**):** a slot, or a key of
    that shape, is two walls and two round ends found together; a pocket with
    rounded corners is none. Its width is read between the walls, its length
    over the ends as the engine's own slot has it, and how far its middle is
    off, each with its own ±. + puts two sizes on the list, its width and its
    length (a kind of size more, *length over its ends*, which only this
    offers: two round faces picked by hand are still measured from middle to
    middle). In the CSV it has a line for each. With one end not seen it is not
    read. On 300 made-up scans the ± covers the truth 98.0 % of the time for the
    width, all of the time for the length and the middle. Not read: a slot whose
    ends are flat or whose wall another cut parts in two; how it leans.
  - Simple does not get all of this: what it would ask (limits) is a question.
    Tori are not read. A fillet
    is offered as the cylinder it is, and its short arc has a wide ±.
  - **Measured on made-up scans** (`test/features.test.js`, `TRIALS=300`): the
    ± covers the truth for a cone's angle 97.3 % of the time, its rim 98.0 %, a
    ball 98.7 %. On a made-up scan of the M12's STEP laid on it by the engine,
    109 features in half a second, 8 of them not seen enough to read. **Not
    tried:** a real scan.
- **Y51 · Sections measured in 2D · Engineer · M · P2.** On a cut: the
  distances, angle, arc and corner radius, diameter and thickness Revo
  Measure lists, and the scan's outline laid over the CAD part's. Checked
  first against what the engine's 2D sheet already does.
  - **What the engine's sheet does** (read in its manual, 24
    December): a cut of the scan lands on its 2D Measure sheet, where points,
    lines, circles, arcs and splines are fitted to it by a click on the edge,
    and the distance between points and lines, the width between near-parallel
    lines and the angle of two lines are read; a circle or arc gives its
    diameter or radius; report, CSV, SVG and DXF of it. So every kind on Revo
    Measure's list can be read there. What it does not do: lay the CAD part's
    outline under the scan's, know a size's nominal or its limits, give a ±, or
    be driven by this app's plans and reports.
  - **Built (24 December): those.** *On a cut*, beside Point, Faces and Size
    (Engineer), cuts the CAD part across X, Y or Z at any place and lays the
    scan beside the cut over it, coloured by how far off it is. An arc clicked
    gives its radius, or its diameter where it goes two thirds round; two lines
    or arcs their distance (a thickness is that) or their angle. No engine is
    asked (`server/src/cuts.js`). Each is an item in the list of sizes, with
    limits, so the verdict, the reports, the CSVs, datums and plans take it as
    any other; the cut stays at its place on the CAD part, and a new CAD part it
    does not go through there loses the size, named. The scan is read within
    0.25 mm of the cut, up to 2 mm where there are few points. Refused, with
    the reason: walls more than 10° from square to the cut, round ones whose
    axis leans, balls and tori.
  - **Measured on made-up scans** (`test/cuts.test.js`, `TRIALS=120`): a 5 mm
    corner, a hole, a cone, a 2 mm wall and three distances, each part made
    otherwise than drawn: the ± covers the truth 97.7 % of the time. Quarter
    rounds of 0.5 to 8 mm alone: 96 %; but 90 % where the scatter hangs
    together over a length like the arc's own and no check of the scanner is on
    record, for the arc alone cannot show it. **Not tried:** a real scan.
- **Y52 · Reports as CSV and JSON · Both · S · P2.** Beside the PDF, with
  the project, part and inspector in the header.
  - **Built (24 December):** every inspection report writes
    `<part>_inspection.json` and `<part>_inspection.csv` beside its PDF
    (`server/src/inspectiondata.js`), and writes them again with it at every
    change of what is measured. At their head: project, part (name, number,
    revision, serial number, customer), inspector, company, scan and CAD part;
    then the verdict with its shares, how the scan was set, every
    characteristic with its limits, its value, its own ± and its result, and
    the places over tolerance. "Cannot be told" is written as that. Always in
    English, in mm and degrees.
  - **The header.** Project, serial number and inspector join the part's own
    fields (`partfields.js`): typed in New scan or when a scan is first looked
    at (Engineer), in a details file, or, on a finished check, under *At the
    head of the report* in Points and faces, which prints the papers anew. A
    measuring plan keeps its project and inspector for every part it measures,
    never a serial number.
  - **What is typed is only ever text.** Escaped in the PDF and its HTML; in
    every CSV the app writes (now one `csv.js` for all; the named points'
    did not guard their names) a cell starting with = + - @, a tab or their
    full-width kin is kept as text; no tag in the Markdown report.
  - **Not tried:** the CSV opened in Excel itself, and the PDF printed with
    the new fields (its HTML is tested).
- **Y53 · Units · Both · S · P3.** cm, m and feet beside mm and inches.
  *Feet done 24 December:* metres and feet are in the list of a file's units, a
  header that names feet as the unit is read, and a length is typed in either.
  The engine opens no feet: it is given a copy in inches. A made scan in feet
  came out as the same one in mm, eight of eight sizes. Not tried: pieces in
  feet merged in the engine. The app still shows its sizes in mm or inches only.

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
| Calibration: the board's code read, two cameras, light planes, each in five positions | Revo | Y38, Y114 |
| Cross, parallel and single line mixed in one scan, switched while scanning (your word of 3 December; a saved scan of yours holds all three) | Revo | Y29, Y31, Y34, Y110 |
| Depth exposure set automatically in the laser modes | Revo | Y26 |
| Colour in marker mode (firmware of June 2026) | Revo | Y37 |
| Export with the left camera as origin | Revo | Y31 |
| Accuracy trimmed from a certified object; temperature | Not there | Y87, Y88 (any route) |
| Ball plate measurement (Ultra) | Revo; Y86 on its scan | Y86 |
| Laser cross, parallel, single line | Revo | Y28, Y29 |
| Full-field, continuous and single shot | Revo | Y32 |
| Dual-axis turntable connected over Bluetooth; turned and tilted from the program | Revo; or this app, Y101 | Y101 |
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
| Graphics card: NVIDIA only for laser modes; CPU or GPU compute mode | Revo | NVIDIA by CUDA, Y55, Y56; AMD's too, Y58; Intel's if possible |
| Templates | Revo; carried by Y13 | Y39 |
| Key frames edit, raw data edit | Revo | Have (Y71, Y119); a region fused again finer: Y21 |
| Fusion: point distance, fast or high quality | Revo | Y19 (route 2) |
| Colour scanning | Revo; point colour kept (K2) | Y37 |
| Texture, texture capture, 3DGS | Revo; texture on the mesh: `CLEANUP.md` K63 | Capturing it, and 3DGS: out |
| Revo Mirror on a phone | Revo | Y44 |
| Open in Revo Measure, Revo Design | This app instead: Y11, Y16 | Same |
| Large turntable, IMU calibration, colour tracking | Revo | Out: other scanners' |

**Beyond it**: a scan taken over with no export; sureness per point (Y20);
measuring plans run on every scan (Y49); advice while scanning (Y42);
frames dropped and fused again as steps (Y21); the cleanup on the card
too (Y57); Linux (route 3); an agent that can start a scan (Y43);
tracking that finds itself anywhere and mends its own mistakes (Y59 to
Y71); the turntable run through a programme of turns and tilts, and turned
to where the scan is thin (Y102, Y103); and the items from other programs
in the table further down.

## Parity for the turntable

Your decision of 2 December: our own code, and features in parity. Read as:
what Revo Scan 6 and the table's users' own tools do with it is matched, but
for the rows marked out. The users' tools were read on 2 December and not run:
the web controller, the Android app as its makers describe it, and RevoPI as
its maker describes it. Revo Scan's column is from its manuals and forum,
checked row by row in Y9.

| What is done with the table | Who has it | Here |
|---|---|---|
| Found over Bluetooth and picked from a list | Revo Scan 6; the web controller; the Android app | Y101 |
| Turned by a typed angle either way; a full turn; on until stopped | The web controller, the Android app; Revo Scan by hand | Y101 |
| Tilted by a typed angle; to 10, 20 or 30° either way with one click | The web controller; Revo Scan by hand, to ±30° | Y101 |
| Back to zero, and stop, for the turn and for the tilt apart | The web controller | Y101 |
| Turning speed (35 to 90 s a turn in Revo Scan; the controller's slider runs wider) and tilting speed | Revo Scan 6; the web controller | Y101, within what the table itself allows (Y100) |
| Direction; step angle | Revo Scan 6; the users' tools | Y101, Y102 |
| Keyboard keys for turn and tilt | The web controller (W, A, S, D) | Y101, with Y79's keys |
| The table's angle read back | The web controller | Y101; used by Y70 |
| One click: a full turn at each of three tilts | The web controller, the Android app | Y102, ready-made |
| Turned in steps with a wait at each; pause, go on, stop; one step forward or back | The web controller | Y102 |
| Rounds from a list: tilt, step, count, waits, speed, back to zero or to the round's start, the tilt put back | RevoPI; Revo Scan 5, since removed | Y102 |
| A shot at each stop, or start and finish round a steady turn | RevoPI, by pressing Revo Scan's capture key | Y33, with the app driving the scanner. Out while Revo Scan scans, by your decision of 2 December: no key is pressed in Revo Scan |
| A wait at each stop for a photograph | The Android app, the web controller | Y102, with a tone. No camera is triggered, as there |
| The table run with nothing scanning | The users' tools | Y101, Y102 |
| Automatic turntable scan; start and pause from the scanner's buttons | Revo Scan 6 | Y33; with the bridge, Revo Scan's own |
| Several exposures at each stop (HDR) | Revo Scan 6, on the Ultra | Y33 |
| Worked from a phone | The Android app; the web controller on a phone | Out, with Y44 (decision 5) |

**Beyond them**: the table's state said in plain words, and found again by
itself; a tilt limit per part; programmes kept per part or fixture and run
with a measuring plan (Y49); the table turned to where the scan is thin
(Y103); and its angle used by the tracking (Y70).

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
| Units mm, cm, m, in, ft | Have (Y53) |
| Alignment: automatic best fit, picked pairs, by hand | Have |
| Alignment: 3-2-1, datums | Have |
| Alignment: RPS, onto a made coordinate system | Have, in Studio (Y47); in a check: Y47, left |
| Alignment: local, on chosen features | The engine has it; in the app: Y47, left |
| Features: point, line, plane, circle, cylinder, sphere, cone | Have, and torus |
| Feature: slot | Have, in Studio (Y46) |
| Fit from a brushed, boxed or lassoed selection; by picked points; typed | Have |
| Features from the CAD part, all at once | Have (Y50) |
| Constructions: intersections, bisector, axis, mid-plane, cut circles | Have most; checked in Y9 |
| Distances and angles between features, with nominal and tolerance | Have |
| Volume | Have |
| Flatness, circularity, cylindricity, parallelism, perpendicularity, angularity, coaxiality | Have, and sphericity |
| Straightness, true position, circular and total run-out | Have, in Studio (Y45); in a check: Y45, left |
| Datums A to Z | Checked in Y9 |
| Deviation colour map, scale and tolerance bands | Have |
| Deviation of chosen faces; labels at points, from a CSV | Have (Y48) |
| Sections by plane, line, axis | Have |
| 2D dimensions on a section; reference outline laid over | Have (Y51) |
| Wall thickness | Have (Revo Measure has none) |
| Report as PDF | Have |
| Report as CSV, JSON; header fields | Have (Y52) |
| Templates run on a folder, with live watching | Have (Y49), and as each scan lands from the scanner |
| 12 languages | Have 9 |
| Evaluated by PTB | Not here; see below |

## Wanted in other programs, and added

Scanning only; post-processing was compared in `CLEANUP.md`. Read from
the makers' manuals and forums on 2 December, none of the programs run.
"Driven" means it needs this app driving the scanner (route 3); "any"
means it works on a scan however it arrived.

| Feature | Who has it, or asks | Here | Needs |
|---|---|---|---|
| Finds its place by itself after a loss | Artec ("Searching for position"); Revopoint, Creality and Einstar users | Y60 to Y62 | Driven |
| Bad frames undone or deleted in laser mode | Revopoint users, the most repeated wish | Y31, Y63; Y71 on Revo's scans | Driven; Y71 route 2 |
| Mismatched areas corrected while scanning | Shining Rigil (claimed) | Y63, Y64 | Driven |
| Markers, shape and colour used together | Shining; Revopoint users | Y69 | Driven |
| Turn the part over and carry on | Shining Flip Scan | Y68 | Driven |
| Saved as it goes; nothing lost in a crash | 3DeVOK; Einstar users | Y72 | Driven |
| Enough-data colours, hole hints | Creality, Shining, 3DeVOK, PolyWorks | Y73 | Driven |
| Finer in a chosen region | Creality, Shining, 3DeVOK; Einstar users | Y74 | Driven; after the fact with route 2 |
| Point distance changed after scanning | Shining FreeScan | Y19 | Route 2 |
| Exposure help, overlay, multi-exposure | Creality, Artec, 3DeVOK; Revopoint users (declined) | Y75 | Driven |
| Voice or tones | Revopoint users; Creality Otter; Peel (vibration) | Y76 | Driven |
| Cutting plane while paused; edit before fusion | Creality; Revopoint users | Y77 | Driven |
| Deviation from CAD while scanning | Creaform EVO Elite, PolyWorks | Y78 | Driven; after each scan, any |
| Scanner buttons and keys set to taste; choices remembered | ZEISS, Shining, Creality; Revopoint and Creality users | Y79, Y34, Y39 | Driven |
| Join the office network | Revopoint users | Y24 | Driven; the bridge has it |
| Global markers reused, deleted, origin set | Creality, Shining; Creality users | Y80 | Any |
| Calibration reminders, a record, temperature | Creality, Shining, ZEISS | Y27, Y38 | Driven |
| Photogrammetry for large parts | Scantech, Creality, Shining, ZEISS, Artec | Y81 | Driven |
| Edges and holes from pictures; pipes | Scantech, Shining | Y82; pipes out | Driven |
| Several scans before processing | Einstar users | Have (Y83) | Any |
| The turntable programmed: rounds of turns and tilts | Revo Scan 5 (since removed); Revopoint users since 2023, with tools of their own | Y102 | The table connected; any |
| A set routine, then only the places that scanned badly, then turned over | Desk scanners for small parts; a Revopoint user, for jewellery | Y103, Y91 | Driven; proposed scan by scan with the bridge |
| An API, a robot | Polyga, Matter and Form, Creaform; Revopoint and Einstar users | Y43 | Driven |
| Cards other than NVIDIA's; Linux | Revopoint users, and you (3 December) | Y58, AMD first priority; route 3, Linux from the start | |
| Laser scanning with no markers | Creality Raptor | Looked at after Y69 | Driven |
| A screen, vibration or a laser pointer on the scanner | Creaform, Peel, ZEISS | Out: hardware | |
| A tracker that watches the scanner, a touch probe | Creaform, Scantech, Revopoint Trackit | Out: hardware | |

## Not in this plan

- **Asking Revopoint for access or permission**, by your decision of
  2 December. Their paid SDK does not cover this scanner in any case.
- **Anything of Revopoint's taken apart, loaded or shipped**; its scrambled
  parameter table read; the scanner's or the turntable's firmware written;
  getting into the scanner's own system by any side door.
- **Revo Scan's keys and buttons pressed for you**, as one user's turntable
  tool does, by your decision of 2 December. The app starts Revo Scan and
  reads what it writes; it does not work its window.
- **Code from the users' turntable project.** It is under the GPL, which does
  not go with this app; only the facts it shows are used, by decision 11.
- **Certified measuring.** Revopoint had Revo Measure's algorithms
  evaluated by PTB. This app's are measured on its own bench. A shop that
  must show certified software needs to know that.
- 3D Gaussian splats, phone apps, driving other makers' scanners (their files
  and projects are in, Y115 to Y117), CAD formats that need a bought reader.
- Licensing, signing, IGES and the Mac build: on hold as before.
  The bridge would work on a Mac build unchanged; route 3 is built for
  Windows and Linux together.

## How it is tested

- **Without a scanner.** The bridge on saved projects (copies of the 73,
  without their frames, are in `testdata/revo`, outside the repository)
  and on a small made-up project that is in it; route 2 on copies of the
  frames files. Route 3 on the `recorded` carrier: sessions
  saved in phase 0 played back, and made-up camera pictures of the bench
  parts, drawn through the real calibration, where the true surface is
  known to the micrometre.
- **Tracking, on its bench (Y59).** Every tracking item is accepted on
  the bench's figures and none may make another's worse. The bench runs
  without a scanner, from recorded and made-up scans.
- **With the scanner.** Y8's reference objects, each time route 2 or 3 claims
  something: the board's flat and its targets, the two bars' lengths in seven
  positions through the volume, each ball's size and roundness, and a gauge
  block's length if one is bought.
- **Against Revo Scan on the same frames.** Route 2 fuses exactly what Revo
  Scan fused, so the two clouds can be laid over each other; route 3 scans
  the same part on the same markers. The bar is in the accuracy section:
  the stated figure on certified objects, and no worse than Revo Scan.
- **Card against processor.** The tests run the processor twin, so they
  need no card and stay as light as now. One further test, run on this
  computer's NVIDIA card, holds each CUDA step to its twin within
  0.001 mm; it is run before any release that touches Y55's layer. No
  other maker's card is tested, so none is claimed.
- **The additions.** Y94's ± on made-up scans, where the truth is known; Y93
  against a worked example of the published method, to the same figures; Y91
  on scans with a patch cut out; Y95's layouts through Y66's check.
- **The turntable.** Every row of its parity table tried on the real table.
  Y101 and Y102 on the pretend table in the tests. On the
  real one, each state brought about on purpose: switched off, carried out of
  reach, held by Revo Scan, Bluetooth switched off on the computer, the
  connection lost in the middle of a programme. Y103 on made-up parts with a
  side known to be unseen.
- **The second look's other items.** Y107 by a report made again from its
  record, to the same figures. Y104 with Revo Scan started and closed
  while the app runs; Y105 with the helper stopped by force, the laser
  watched; Y106 against Revo Scan's own points of the same frames.
- **The reference bench must not score lower** for parts that came through
  any of this than for the same scan dropped as a file.
- Tests one file at a time and light on the processor, as now.

## What could go wrong, and what then

Gathered from the rest of the plan on 2 December, each with what is done if it
happens.

| What | Where it would show | What then |
|---|---|---|
| The frames file cannot be read (it can: Y6, 2 December), or a Revo Scan update changes it | Y6, Y17 | Route 2 is dropped and the bridge stands. Route 3 records its own test scans, and keeps Revo Scan's clouds, not its frames, as its yardstick |
| The scanner wants an answer only Revopoint's program can give | Y25 | Route 3 stops; nothing is forged. The bridge and route 2 stand |
| A Revo Scan update changes what it writes, or locks it | Y17, on the first scan after the update | The app says so and reads nothing by guess. The reader is brought up to the new version if that is still plainly readable. You keep the installer of the last version known to work |
| A firmware update changes how the scanner talks | On connecting (Y23, Y40) | The app names the firmware it knows and falls back to the bridge. It never writes firmware, forward or back |
| Our own reading of the pictures falls short of the stated accuracy | Y85 beforehand, Y86 after | That route's scans stay "trial". Measuring goes through the bridge; the route serves reverse engineering, where less is needed |
| Tracking does not reach its bar | Y59's bench | Route 3 is offered for marker scanning only, or not at all. Y71's mending of Revo Scan's own scans keeps its worth |
| The early trial of the line matching fails, or no pictures can be had for it | Y106, before Y10 | Y10 says so. Route 3 is not begun on hope: it starts with that one step and stops after it if it fails. The bridge and route 2 stand |
| Your turntable does not answer as its users' notes say | Y100 | What Revo Scan sends it is watched, as decision 1 allows. Failing that the table stays Revo Scan's: its own turntable mode through the bridge, and stops turned by hand, tracked by Y70 |
| Revo Scan and the app want the scanner, or the table, at the same time | Y104, Y101 | One at a time, said plainly. The app lets go of both whenever it is not using them |
| The lawyer's read says no | Y2 | The bridge, on files that are plainly readable, is the least exposed and is asked about first. Routes 2 and 3 stay on this computer or stop; nothing built on them goes to a client |
| One scanner, one card and one person to test with | | Claims are kept to what was tried: this scanner model, NVIDIA cards with the processor twin for the rest, and Y96's list of models. Work goes on without the scanner, on recorded scans |
| Route 3 is months of work and may not be finished | Y10, and each phase's end | Each phase ends in something usable. The bridge with phases 4 and 5 is already scanner to part and report in one window |
| Revopoint brings out its own way in for Metro scanners | | It is taken as one more carrier beside Y23's, if its terms allow the app to go to clients |

## The order now (6 December 2026): any scanner's captures

Your word of 6 December: "restructure the priority of the scanner to dos I
want focus on cleaning, aligning, and meshing of imported raw captures from
scanner apps like revoscan, crealityscan, einstar and such, support all file
formates and provide all the tools that is standard in those apps in this
one. but also have a very strong auto conversion." And the same evening:
"include tools like lasso to clear out errious points or smart select of
items with an invert so you can delete all but the item selected."

This section goes before every older order in this plan and in
`CLEANUP.md`; `FEATURES.md`, "The order now (24 December 2026)", goes before
it, as the owner's later word. Where its steps stand: 2 and 4 built; 1, 3 and
5 built for Revo Scan, the other makers waiting for their files; 6 built but
for the texture in the 3MF; 7 yours; 8 with K81 built, K80 built and off, and
K82 on in `FEATURES.md`'s batches. The new cleaning, aligning and meshing items (K61 to K78) are
in `CLEANUP.md` under phase 7; the new items for the makers' programs (Y115
to Y119) are below.

**How I read your word** (say if any is wrong):

- **The scanner programs do the scanning; this app does everything after.**
  Driving the scanner from here (route 3) is set aside, not deleted: its
  order of 3 December stands below for the day it is taken up again, and
  what is built of it stays in the app behind the add-on's switch.
- **"Raw captures"** are what those programs save: the clouds and meshes
  they export, their project folders read where they lie (as Revo Scan's
  are today), and their frames before fusion wherever a project keeps them
  in a form that can be read.
- **"All file formats"** is every format those programs write or read
  (the table below), in and out.
- **"All the tools that is standard"** is every tool the three programs
  have for a cloud or a mesh after the scan (the table below), texture
  included, which `CLEANUP.md` had left out.
- **"A very strong auto conversion"** is one press from a raw capture to a
  clean, aligned mesh, and on to the CAD part by the flow the app has, with
  no question asked; measured on real scans from each maker, and saying so
  itself when it is not sure.
- **Looking inside another maker's project files** follows the rule already
  set for Revo Scan's: for your own use now, to clients after the lawyer.
  Their exported files need no such care.

**Where it stands.** Most of the back half is built (`CLEANUP.md`, K1 to
K60) and Revo Scan 6's projects come in by themselves (routes 1 and 2).

| Have today | Missing, worst first |
|---|---|
| Revo Scan 6's projects taken as they are saved, fused again from their frames, the frames checked and mended, the marker layout checked and shown on the part | **Any other maker's projects**: Creality Scan and Shining's programs are not read at all (Y115, Y116) |
| In: STL, PLY, OBJ with its MTL and pictures, 3MF, STEP, ASC, XYZ, PTS, PCD, PTX, LAS, LAZ (point formats 0 to 3, 6 and 7), E57, GLTF, GLB, FBX, plain text and CSV clouds, marker files (K61). Out: the same and FBX, GLTF beside GLB, LAS, markers as P3 and `.mkf` (K62) | LAZ with near infrared or waveforms is refused with the way round; Shining's P3 and Creality's marker file read by a guess at their layout, and the units of Revo Scan's own FBX and GLB unconfirmed: each waits for a real file (K61) |
| Selecting by rectangle, polygon, lasso, brush, a line, a piece or the item whole by a click (K64, K65), connected, grow, shrink, invert, delete, keep only, the cutting plane by hand, through three markers or from a P3 file (K66); the selection tools in Simple (K65) | The item's click leaves the strands off a Revo scan's edges out (K64, 9 December), but each strand's first 1.5 mm and a fringe so thick it counts as surface; on 2 million points that costs 2.7 s more |
| Stray points, isolation, base, overlap, smoothing, simplifying, marker dots, all as steps that can be changed afterwards | A part of about 40 mm with flat faces read as a marker block; a clamp touching the part taken only where the scan tells it apart by colour, scatter or spacing, else said as unsure (K75) |
| Alignment by shape, by three or more pairs, by markers found or picked by hand (K69); nudging and typed moves; a flat made the base; plane, line, point; all scans together; merge; a thin sheet, a near-round cup and a long box placed right or refused, a sheet's far side offered near the truth, the cup's turn and a sheet's far side told by markers where the shape cannot (K70) | The cup's first scan refused (it shares no marker, and fits as well at every turn of 30°); a sheet's far side offered, not placed, unless markers turned over with it (its shape cannot tell how far) (K70) |
| Meshing open, half-closed or closed, from quick to fine, at most a number of triangles, spikes removed, even triangles; holes told apart and filled flat, curved, tangent, by bridge; smooth, brush, simplify, repair, cut and close, mirror, scale; a textured scan's texture on the mesh written, or one made from a Revo Scan project's colour pictures, and shown textured in the view, its brightness and contrast as they are typed (K63) | The texture in the view not yet tried on a Revo Scan project scanned in colour: none is on this machine (K63) |
| One click in Simple, presets, many at once, the AI that finds the part | **Auto measured on other makers' scans, checking itself and trying again** (K74, K75); frames mended and fused inside the one click (K78) |

**The steps.** Each ends in something measured, as before.

1. **Everything comes in** (K61, Y115, Y116). Every format the three
   programs write is read; Creality Scan's and Shining's projects show in
   the window beside Revo Scan's, each scan with "Clean it", "Model it" and
   "Inspect it". *Needs you:* a few projects and exports from Creality Scan
   and from EXStar (or EXStar Hub or StarVision), yours or a client's; I
   have none to read. *Done when:* one file of every format in the table,
   from each program that writes it, is read without a fault, colour and
   normals kept; and a scan saved in each program is in the window within
   seconds.
2. **Every tool, by hand** (K64, K65, K68, K71). The item selected whole by
   one click and everything else deleted by one more; the lasso and its
   kind where Simple can reach them; 3-2-1; the makers' meshing choices.
   *Done when:* every row of the tools table reads "Have" or is marked out
   with its reason, each tried on a scan from the program it came from.
3. **Auto, strong** (K67, K74, K75, K76, K78, with K23, K24, K38 and Y41
   as built).
   One press on a raw capture: frames checked, mended and fused where the
   project has them; cleaned; pieces of one part aligned and merged;
   meshed. After each step the result is checked, and a step that lost part
   of the item or left the pieces apart is tried another way. *Done when:*
   on the bench of real scans from each maker, with no question asked, the
   item is kept whole (99.5 % of what a hand-cleaned copy keeps), 98 % of
   what is not the item is gone, the mesh lies within ±0.1 mm of the cloud
   over 95 % of it, and every scan it got wrong is one it said it was
   unsure of. The figures are proposals; say if they should be harder.
   *9 December (K75):* a clamp joined to the part found by its shape,
   taken where the scan tells it apart, else said. 34cf221e and 44a8ac6f,
   whose owners cut part of the item itself out of the hand-cleaned copy,
   are scored on the item alone: the bench passes 11 of 11.
4. **Aligning that holds** (K70, K69). The open problems of K57, K58 and
   K51, and markers picked by hand. *Done when:* the thin sheet, the cup and
   the 300 mm box are each placed right or refused, never placed wrongly.
   **Done 7 December** (K70, K69): none placed wrongly on the bench of hard
   cases or the Revo merges; Merge_01 left out in the one click. 9 December:
   read against the truth in Revo's merge, Merge_01 offered 0.39 mm from it
   (was 64 mm), the cup's one wrong placement refused. Later the same day:
   where the shape leaves a scan open its markers place it, the cup's second
   scan 0.156 mm from the truth; a sheet's far side placed where markers
   turned with it; a made-up sheet placed 82 mm off now refused. None placed
   wrongly in 120 cases of the bench or on Revo's merges.
5. **The frames of other makers, and by hand** (Y117, Y118, Y119). What
   Creality's and Shining's projects keep before fusion, looked at as Revo
   Scan's was (Y6): where the frames and their places can be read, the
   app's own fusion, mending and marker check work on them as they are.
   Revo Scan 5's projects. Frames left out by hand (done 7 December,
   Y119). *Done when:* each
   maker's raw state is either fused here to no worse than its own
   program's cloud, or written down as not readable with what was tried.
6. **Out again, and the rest of the tools** (K62, K63, K66, K72, K73, K77).
   Every format written; textures kept through the steps and made from the
   colour pictures where a project has them; the cutting plane from three
   markers; even triangles; area and volume; a watched folder.
7. **Before it goes to anyone** (K47, K49's rest, K56): a part of known
   size scanned, what the audit left open, the release.
8. **What a review of every open plan added** (23 December; `CLEANUP.md`
   phase 8, K80 to K94; K81 built, K80 built and off by default). First the two that finish "a very
   strong auto conversion": one press from a raw capture through the
   cleanup to its STEP as one job (K80), and each place the one press is
   unsure of shown by a click, with its two answers (K81). Then a scan
   added to a cleanup already begun (K82) and the rest as wanted. The
   window's own items are `STUDIO.md` phase 5; a scan added to a finished
   part is `ROADMAP.md` B8.

Set aside until you say, in the order they had: our own points from the
cameras' pictures (Y106), commands to the scanner (Y110), a scan of our
own, tracking while scanning (Y59 to Y68, where it does not serve saved
frames), our own calibration and the accuracy check on the board (Y38,
Y113, Y114), the rest of Revo Scan's scanning, the turntable, Wi-Fi, Linux
on the Steam Deck (Y58), and the recordings (Y112). Phase 5, measuring
against Revo Measure, shares nothing with this and is mostly built: left are
Y46, Y93, and Y45 and Y47 in a check (in
Studio they are).

**The new items for the makers' programs.**

- **Y115 · Creality Scan's projects · Both · M · P1.** A second brand
  add-on (`docs/scanner-addons.md`): the projects folder watched (opened by
  an `.obp` file; by default under `AppData/LocalLow/Creality/CrealityScan
  4/Projects`), each sub-project's fused cloud, mesh and marker file taken
  as Revo Scan's are. Its projects are not readable across its own
  versions, so each version read is named, as `knownVersions` does.
- **Y116 · Shining's projects · Both · M · P1.** A third add-on, for
  EXStar, EXStar Hub and StarVision (`.proj`): a project group's clouds
  (ASC), meshes and global markers (P3, which can hold the cutting plane
  too). Nothing of the layout is published; it is read from your samples.
- **Y117 · Other makers' frames, found out · Both · M · P1, after Y115 and
  Y116.** Both programs keep a raw state in the project and export none of
  it. Looked at once each, read-only, as Y6 did for Revo Scan: whether the
  frames, their places and the markers can be read. Where they can, the
  brand gives `openFrames` and gets fusion (Y19), mending (Y71) and the
  marker check (Y66) with no further work.
- **Y118 · Revo Scan 5's and Revo Metro's projects · Both · S · P2.** For
  other Revopoint scanners: a `.revo` project, its frames as a depth
  picture, a place and a colour picture each (as its users describe them;
  nothing is published). **Waits for a file** (24 December): no `.revo`
  project is among the test scans.
- **Y119 · Frames left out by hand · Engineer · M · P2.** Revo Scan's "Key
  Frames Edit": the frames along the scanner's path, picked in the 3D view
  or by a stretch of numbers, left out or put back, on top of what the
  check proposes (Y71).
  **Done 7 December** (`byhand.js`, `frameview.js`). "Leave out frames
  by hand" under a scan opens its frames on the scanner's path, over the
  scan's points. Each frame is a dot, coloured by what fusion does with it.
  A click picks a frame, Shift and a click a stretch; the slider and two
  number boxes pick too. "Leave out" and "Put back" change the choice. A
  frame the check leaves out, put back, is fused as Revo Scan placed it.
  The choice is kept per project in the app's data
  (`frames-by-hand.json`), stands after a restart, and every fusion of
  the project takes it with the check's steps. Shown on a copy of a real
  Revo Scan project (224 frames with points): frames 18 to 25 left out and
  frame 68 put back in the window; after a restart the row still said so,
  and the fusion took 216 frames. Tests: `server/test/byhand.test.js`.

**Every format**, as the makers' manuals list them (6 December):

| Format | Revo Scan | Creality Scan | Shining | In | Out |
|---|---|---|---|---|---|
| Cloud: ASC | yes | yes | yes | Have | Have |
| Cloud: PLY | yes | yes | no | Have | Have |
| Cloud: OBJ | yes | unclear | no | Have | Have (K55) |
| Cloud: XYZ, PTS, PCD, PTX, E57, LAS, LAZ | no | no | no | Have; LAZ but for near infrared and waveforms | Have but LAZ; LAS since K62 |
| Cloud: plain text, CSV | no | no | no | Have (K61): any separator, decimal commas, a header | no need |
| Mesh: STL, PLY, OBJ | yes | yes | yes | Have | Have |
| Mesh: 3MF | yes | yes | yes | Have | Have |
| Mesh: GLTF, GLB | yes | no | no | Have (K61) | Have; GLTF since K62 |
| Mesh: FBX | yes | no | no | Have (K61), binary and text | Have (K62), binary |
| Textured: OBJ with MTL and a picture; PLY | JPG | PNG | JPG | Read, the picture's colour on the vertices (K61) | Have (K63): the texture on the OBJ, PLY, GLTF, GLB and FBX written, the scan's own UVs where its triangles are kept |
| Markers | `.mkf` in the project | a file, its kind not stated | P3 | `.mkf` have; P3 and text lists (K61), a guess until samples | P3 and `.mkf` (K62); the P3 a guess |
| Project | `.revox` (6), `.revo` (5) | `.obp` | a group; `.proj` | 6 have; Y115, Y116, Y118 | never written |
| Gaussian splats | 3DGS | splat, spz | no | Out | Out |

**Every tool** the three programs have for a cloud or a mesh, after the
scan. "Have" names the item that built it.

| Tool | Revo Scan | Creality Scan | Shining | Here |
|---|---|---|---|---|
| Fusion at a point distance, two qualities | yes | yes | fixed at the start | Have for Revo Scan's frames (Y19); others Y117 |
| Frames edited | Key Frames Edit | no | Rewind | Have: by the check (Y71) and by hand (Y119) |
| Outliers, isolation by a rate | yes | by connected and invert | by connected and invert | Have (K6, K7) |
| Overlap, cloud smooth, cloud simplify | yes | no | no | Have (K10 to K12) |
| Marker dots removed, their holes filled | Revo Metro | yes | at meshing | Have (K13, K17) |
| Markers edited | no | yes | yes | Have (K13's list) |
| Base removed | while scanning | while scanning | no | Have, after the scan (K8) |
| Cutting plane: fitted, three points, a line | a line | fitted, three points, three markers | fitted, a line, markers | Have: by hand, through three markers, from a P3 file (K66) |
| Rectangle, polygon, lasso | yes | yes | yes | Have (K9); in Simple K65 |
| Brush | no | no | yes | Have (K9) |
| Along a line | no | yes | yes | Have (K65) |
| Connected, through or seen only, invert, delete, undo | yes | yes | yes | Have (K9, K1) |
| Delete what is not selected | Revo Metro | by invert | by invert | Have ("Keep only") |
| The item selected by a click | Smart Crop, while scanning | no | no | Have (K64): right on 46 of 46 Revo scans, whole on 41, a strip of table, flare or marker block cut on 5, the strands off the edges left out |
| Alignment by shape | up to 9 | pairs | yes | Have (K25), all together |
| By three or more picked pairs | yes | yes | yes | Have (K26) |
| By markers, found | no | yes | yes | Have (K27) |
| By markers, picked | no | yes | yes | Have (K69) |
| Turn and move by numbers | no | turn only | yes | Have (K28) |
| Plane, line, point (3-2-1) | no | no | yes | Have (K28, K68) |
| Meshing: quality, a triangle limit | quality | triangles | triangles | Have (K15, K19, K71) |
| Closed, half-closed, open | by a fill ratio | closed or not | all three | Have (K15, K71) |
| Small holes filled while meshing, by perimeter | by ratio | yes | yes | Have (K16) |
| Spikes removed | no | yes | yes | Have (K71) |
| Holes filled one by one: flat, tangent, curved | flat, curved | all three | all three | Have (K16) |
| Bridge | no | yes | no | Have (K16) |
| Mesh smooth, simplify, floating parts | yes | yes | yes | Have (K18, K19) |
| Smooth brush | yes | no | no | Have (K18) |
| Even triangles ("Mesh Optimization") | no | no | yes | Have (K72) |
| Repair ("Mesh Doctor") | Revo Scan 6 | no | no | Have (K20) |
| Cut and close, mirror, flip, scale | no | no | yes | Have (K21) |
| Texture from the colour pictures | yes | yes | yes | Have (K63, 7 December): a textured scan's own picture carried onto the mesh, or one made from a Revo Scan 6 project's colour pictures, each placed by its markers' dots |
| Texture's brightness and contrast, its layout | no | no | yes | Have (K63): brightness and contrast; the layout the scan's, or a square a triangle where laid on again |
| AI: retexture, head, body | no | yes | no | Out: not for parts |
| Distance, angle | Revo Scan 6 | yes | distance | Have |
| Area, volume, the box | the box | area | area, volume | Have (K73): the box of the points and of a selection; the mesh's area, volume (closed only) and box |
| Deviation from the CAD part | Revo Measure | no | no | Have |
| One click: fuse, mesh, texture | yes, no settings | yes, six settings | StarVision | Have (K23, K38); made strong K74, K75, K78 |
| Many at once | yes | no | no | Have (K39) |

Not found in any of the three, and here: steps changed after the fact,
alignment of all scans at once, holes told apart, AI on a fused cloud,
the frames mended, the marker layout checked.

**What needs your hands.**

| What | For | How long |
|---|---|---|
| Projects and exports from Creality Scan and from one of Shining's programs: one in each mode you or a client use, the project folder whole | Steps 1 and 5 | Copying them |
| A scan in colour from each, with its textured export | K63 | The same |
| Whether you have those programs installed, or only their files | Y115, Y116: watching a projects folder needs the program's own | A word |
| A part of known size, scanned (decision 7 of `CLEANUP.md`) | Step 7 | An hour |

Sources for the tables: the makers' manuals and release notes, read 6
December. Revopoint: revopedia.revopoint3d.com (Revo Scan 5 manual, File
Format, Revo Metro manual). Creality: wiki.creality.com (CrealityScan 4
pages and release notes). Shining 3D: docs.shining3d.com (EXStar 1.0.1,
EXStar Hub 1.1.2, StarVision 1.3.1, EXScan HX 1.4.1) and
support.einstar.com. What a Revo Scan 5 project holds comes from its
users' forum, not the manual. "No" in the tables means not in the manual,
not shown absent.

## Next, in order (3 December 2026, evening)

**Set aside on 6 December:** "The order now" above goes before this. It is
kept as the order for driving the scanner from the app, for when that is
taken up again.

Your word of 3 December: "I need it to be feature complete and if possible be
able to calibrate via the calibration plate that was included … dont be afraid
to use and test that knowledge, main goal is to get it working perfectly." I
went back over everything found so far, looked again at what others have
published, and tried what could be tried at once. This section is the result
and goes before the older order below wherever the two differ.

**How I read your word** (say if any is wrong):

- Route 3 goes on, for your own use: decisions 2 and 12 are answered. Y10 is
  still written, as a record of what was measured, not as a gate.
- Everything Revo Scan does with this scanner is first priority (the items
  marked "was P2").
- Calibrating with the board is first priority (Y38, Y113, Y114).
- Commands that Revo Scan was seen to send, with its values, may be tried on
  the scanner without asking for each. The never-send list stands. Someone
  is in the room whenever the laser may come on.

**Where it stands.**

| Shown to work | Not shown yet, worst first |
|---|---|
| Routes 1 and 2: Revo Scan's scans taken over and fused again here | **Our own points from the cameras' pictures, to the scanner's accuracy** (Y106). A first try found the lines' partners on ten kept frames, of a scene out of range; nothing is measured yet |
| Every mode read from the scanner with nothing sent; each frame names its mode, its time and the buttons | The full rate held: 89 frames a second, 342 MB a second, through the reader and the card (Y108, Y54) |
| What Revo Scan sends for every mode and setting it has, but HDR, Wi-Fi and marker-mode colour | Tracking at its bar (Y59 to Y68) |
| The scanner's own calibration read: both cameras and the laser lines, fitting Revo Scan's points to half a pixel (Y111) | A calibration of our own as good as the scanner's (Y38) |
| In full-field the scanner sends depth already worked out | Whether the laser goes out by itself when our reading stops (Y105) |
| The temperature, in the app | The scanner under Linux (Y58); the turntable (Y100); Wi-Fi (Y24) |

**The steps.** Each ends in something measured. A step that misses its
mark is stopped and brought to you, not built on.

1. **The reader and the recordings** (Y108, Y109, Y112). The camera reader
   in the helper, then a set of raw recordings of known scenes in every
   mode, each beside Revo Scan's own scan of the same scene. With you, in
   the same sitting: whether the laser goes out when the reading stops, and
   Revo Scan's accuracy check recorded on the cable (Y113). *Needs you:
   about an hour. Done when:* every mode is recorded at its full rate with
   every missing frame counted, and the buttons work live in the window
   (Y34).
   - **Where it stands, 3 December:** the reader, the live view, the
     recording, the buttons and the installers' part are built and tested
     with a fake reader. Tried on the scanner the same evening in its
     start-up cross: the rate, the frames missed, the four buttons, a
     recording, the window, and the laser going out on stop (see Y108).
     Full-field streamed too (3.3 a second in the start-up state). Left: the
     parallel and single lines, once the scanner is set to them; Y112's
     recordings, Y113 and a photograph of the board's back.
2. **The calibration read whole** (Y111). No scanner needed. *Done when:*
   the single line's own numbers are read and one reader serves Y27, Y29
   and Y38.
   - **Done, 3 December:** every number in the files is read, and one
     reader (`brands/revopoint/calibration.js`) serves the later steps.
3. **The heart: points from pictures** (Y106, with Y54 on the card). On
   step 1's recordings: line centres, partners by the scanner's own curves,
   points; laid over Revo Scan's points of the same scene. *Done when:* a
   median of 0.03 mm from Revo Scan's own (what its own frames scatter by),
   on the board and on a part, in cross, parallel and single line, and in a
   recording that switches between the three; and single frames of the
   board's flat no rougher than Revo Scan's of the same scene, which is
   where the stated 0.015 mm a frame is first looked for. This is the one step that could still
   end route 3 for the laser modes. If it misses after two weeks' work, it
   comes to you with what was found. One other person has got this far in
   the open, on a MetroY Ultra in cross mode: a flat board to 0.03 to 0.04
   mm, with the two line families 0.16 mm apart and a 62 mm rim read as
   59.9. So finding the partners is not the hard part; the accuracy is.
   - **Groundwork done, 3 December** (no scanner): the line finder, the
     pairing by the scanner's curves and the points are in the app
     (`capture/centres.js`, `brands/revopoint/lines.js`), with tests on
     drawn frames of known surfaces (0.004 to 0.012 mm median, no wrong
     points, nothing from a surface out of range). Waiting on step 1's
     recordings for the real pass mark, and on the card for the speed
     (66 to 104 ms a frame on the processor).
4. **The scanner told what to do** (Y110, Y23, Y25, Y104, Y105). Through
   the helper that already reads the temperature: the stream stopped and
   the laser off, the start-up from cold, each mode, exposure, gain, the
   lights, the range, and the calibration read from the scanner as Revo
   Scan reads it at every connect. *Done when:* from a scanner just plugged
   in, with Revo Scan never started, every mode is set and read back right
   (byte 18 and the rate), and the laser is off within a second of every
   stop, a pulled cable and a killed helper included.
5. **The first scan of our own** (Y85, Y28 to Y31, Y55, Y56, Y72). A laser
   scan on markers over the cable, on Windows, in cross first and then with
   the kind of line switched while it runs. *Done when:* the same part
   scanned here and in Revo Scan agrees within what two Revo Scan scans of
   it differ by. It is still marked "trial" (rule 3) until step 7.
6. **Tracking** (Y59 to Y68), on the bench of bad scans, to its bar.
7. **The stated accuracy matched, and our own calibration** (Y8, Y27, Y85,
   Y86, Y114, Y38, and the bars of Y90 when made). Your word of 3 December,
   again: "try to match the accuracy stated for the metro y ultra". The
   figures are Revopoint's: 0.015 mm for a frame, 0.01 mm from frame to
   frame, 0.015 + 0.04 mm × L over a volume (0.021 mm at 150 mm, 0.033 mm at
   450 mm). *Done when:*
   - our own scans, with the scanner's calibration, read the board and the
     bars within those figures and no worse than Revo Scan the same day
     (rules 1 and 2), in each kind of line and with the kinds mixed. Only
     then does "trial" come off;
   - a calibration made here, in Y38's four steps, passes the same check
     as the scanner's own, and the bars read the same with either.
   What limits the proof is the reference, not the app: until a bar's
   length is known from outside (decision 10), the app can show "as good as
   Revo Scan" and not yet "within the stated accuracy".
8. **The rest of Revo Scan's scanning**, cheapest first: parallel and
   single line (with step 3 done, a matter of their own curves), range and
   base (Y36), the presets (Y35), the buttons' choices and templates (Y34,
   Y39), full-field (Y32), colour (Y37).
9. **The turntable** (Y100 to Y102, then Y33, Y70, Y103). It shares nothing
   with the scanner's cable, so Y100 to Y102 can be done on any day from
   now; the turntable scan itself needs step 8's full-field and colour.
10. **Wi-Fi** (Y7's rest, Y24), last: nothing of it is known yet, and
    everything before it works on the cable.

Alongside all of it: Linux and the AMD card on the Steam Deck (Y58), tried
at steps 1, 4 and 5 and not left to the end; and the features from other
programs (Y73 to Y83), each when the step it hangs on is done.

**What is still to be found out**, and how. The first five are cheap and
change what is built.

| What | How | Needs you | For |
|---|---|---|---|
| How close our points come to Revo Scan's of the same scene, mode by mode | Step 1's recording of the board at a known distance, with Revo Scan's points of it | In step 1's sitting | Y106 |
| Whether the laser goes out when the stream closes. **Found, 3 December:** at once | Watched, then the stream closed | Two minutes | Y105 |
| What Revo Scan's accuracy check and calibration use and write | Recorded on the cable while you run them (Y113) | 15 minutes; a full calibration only if you choose | Y38 |
| The board: its grid's measure and what its code holds | Its pictures from step 1, and a photograph of its back and its label | A photograph | Y114 |
| Parallel and single line in the calibration; the eight extra numbers a line. **Found, 3 December:** the single line is a sheet in mm, the eight numbers corners of the range (Y111) | Your saved scans in those modes | No | Y111 |
| What Revo Scan writes into a project, and when | A short scan in each mode with the folder watched (Y5) | In step 1's sitting | The bridge, Y112 |
| "Turntable HDR" and colour in marker mode | A recorded session with each switched on | 10 minutes | Y33, Y37 |
| The turntable: its name, services and answers | Y100 | 20 minutes | Y101 |
| The blue light's own calibration, if there is one (others name `/data/camparam_blue/`; Revo Scan was never seen reading it) | The read tried once in step 4 | No | Y32 |
| The scanner under Linux, where others saw one picture type stop after a use | The Steam Deck, at step 1 | The Deck on the network | Y58 |
| Wi-Fi: how the scanner is found and what travels. Other Revopoint models answer plain web requests on 192.168.179.1 in their own hotspot, carrying the same text commands, with the pictures as a web stream; a MetroY Pro is said to use the same address | A watch of the network while Revo Scan connects, on the battery grip; then those requests tried | 30 minutes | Y24 |
| The papers: a certificate, the laser's label | Photographs (Y84). Revopoint states class 2M for the Ultra | 10 minutes | Y84, Y105 |

Not to be found, it seems: a motion sensor (asked twice by Revo Scan, never
answered) and a fan reading (none of the answers looked like one).

**What looking further afield gave** (3 December; sources at the end):

- Revopoint's own account of calibrating: the accuracy check first, then
  five positions for the cameras and five for the light planes, ten
  minutes' warm-up, and a warning beyond 2 °C from the calibration's
  temperature. Now under Y38.
- Its owners' reports: accuracy checks that fail on a new Ultra, "too hot"
  warnings at 29 to 32 °C, a ball plate reading 0.02 mm out after four
  calibrations, error that changes sign between cold and warm. So the
  temperature belongs in every check and calibration here (Y88 has it).
- Revo Scan 6.4.5 is still the newest; nothing in its or Revo Metro's notes
  of 2026 is missing from the parity table but the rows added to it today.
- Others' notes on the scanner's commands, read again in full (the
  sources under "What others found" in `docs/capture-usb.md`): they agree
  with what was decoded here of the calibration, name the eight extra
  numbers of a line (the four corners of where it is valid), and add three
  cautions for step 4: 150 ms between commands, never the frame time
  (`0x910`) without the exposure, never four writes in one command. The
  turntable's commands as its users published them are plain text over
  Bluetooth (Y100 tries them, by decision 11).
- What owners ask Revopoint for and do not get: tilt programmes for the
  two-axis table (Y102 has them), several scans of a part in one project
  (Y14), raw fusion that deletes nothing (Y19), Linux (route 3).

## The order

This is the order as first planned, kept as a record: "Next, in order" went
before it, "The order now" before that, and `FEATURES.md` before them all.

1. **Now, side by side:** phase 0 with the scanner connected and the bridge
   (phase 1), the accuracy check and trim among its first items (Y86, Y87,
   Y89). The turntable is looked at in the same days (Y100), then connected
   and given its programme (Y101, Y102). Phase 5 can start the same day; it
   shares nothing with the rest.
2. **Y10**, the go or no-go, with the early trial of the line matching in it
   (Y106).
3. **Phase 2** if the frames file is readable, beginning with the card's
   layer (Y55), with the mending of Revo Scan's own scans (Y71) as its
   first result for tracking. It also gives route 3 its test data and its
   yardstick, so it comes first even if route 3 is a go.
4. **Phase 3**, cable first: the laser cross on markers, with who has the
   scanner and the laser's safety settled for that first scan (Y104, Y105);
   then tracking (Y59 to Y68) until it meets its bar; and only then Wi-Fi, the
   turntable scan, the other modes and the items from other programs.
5. **Phase 4** alongside: Y41 as soon as the bridge works.
6. **The additions of 2 December (Y91 to Y99):** Y96 and Y99 with the bridge;
   Y94, then Y92 and Y93, in phase 5 once Y49 runs; Y91 and Y95 once Y41
   works; Y97 and Y98 before the app goes to the first client with scanning in
   it.
7. **The second look of 2 December (Y100 to Y107):** each is placed above.
   Y100 in phase 0; Y101 and Y102 as soon as it is done; Y106 before Y10; Y107
   with the first inspection report that comes through the bridge; Y104 and
   Y105 with the first scan the app drives; Y103 after Y102 and Y73.
8. **Reading the streams (Y108 to Y110)** and all that follows: as under
   "Next, in order".

## When each phase counts as done

| Phase | Done when |
|---|---|
| 0 · Find out | Y10 is written on measured facts: what the scanner gives with no command sent, what Revo Scan writes and when, the yardstick on the board, the card's figures, and the early trial's result or why it could not be run |
| 1 · The bridge | A scan fused in Revo Scan is in the window within seconds and is a part or a report with one click; all 73 saved projects are read without a fault; the accuracy check gives a dated report on the board |
| 2 · Own fusion | The app's cloud from a project's frames is no worse than Revo Scan's of the same frames on Y8's objects, at the point distance asked; card and processor agree to 0.001 mm; Y71 mends a bench scan Revo Scan got wrong |
| 3 · Driving the scanner | First: a laser cross scan on markers over the cable with Revo Scan not running, on Windows and on Linux, tracking at its bar (decision 9), accurate by rules 1 and 2 or marked "trial". After that, each further mode by the same rules |
| 4 · One flow | In Simple, one button takes a part from the scanner to a CAD part or a report, with at most one question asked |
| 5 · Measuring | Every row of the Revo Measure table reads "Have" or is marked out with its reason |

## How much work it is

The sizes on the items, added up on 2 December so that the go or no-go has a
figure to look at, again on 3 December when Y58 became first priority, and
once more that day for Y108 to Y110 (seven days, all first priority). That
evening Y111 to Y114 were added (eight days) and seven items of Revo Scan's
own scanning became first priority, by your word that it be feature complete
(34 days moved, none added).
Working days for one person, at the least each size can mean: S 1, M 3,
L 5, XL 20. Items that wait on a Banana Scan pull request, and
those only you can do, are counted apart and not in the days.

| Phase | Items | First priority | Its days, at least | All days, at least | Engine | Yours |
|---|---|---|---|---|---|---|
| 0 · Find out | 17 | 14 | 28 | 29 | 0 | 2 |
| 1 · The bridge | 15 | 10 | 28 | 37 | 0 | 0 |
| 2 · Own fusion | 7 | 5 | 21 | 29 | 0 | 0 |
| 3 · Driving the scanner | 51 | 38 | 167 | 240 | 0 | 0 |
| 4 · One flow | 11 | 3 | 13 | 37 | 0 | 0 |
| 5 · Measuring | 12 | 3 | 13 | 27 | 3 | 0 |
| **All** | **113** | **73** | **270** | **399** | **3** | **2** |

So the first-priority items alone are some 54 weeks of one person's work, and
everything about 80, before anything goes wrong. The sizes are guesses, and
"or more" stands behind every L and XL. Phase 0 is about 6 weeks and phase 1
about 6, and they can run side by side; driving the scanner is 33 weeks of
first-priority work by itself. That is what Y10 decides on.

## What it costs in money

The plan adds up weeks; this is the money, as far as it is known on 2
December. Little of it is firm.

| What | About | How firm |
|---|---|---|
| The two bars, their plate and the case (Y90) | Up to $185 | The price caps of the buying list. The balls' price is not confirmed |
| Scanning spray, only if the balls glint | $30 | My estimate |
| The lawyer's read (Y2) | Not known | To be asked for as a fixed price for four questions. The one unknown that matters |
| A way to "within the stated accuracy" (decision 10): micrometers over the balls, a gauge block with two more balls, or a lab | Not priced | The buying list asks for the prices. By my estimate the two large micrometers alone are more than the whole kit |
| Revopoint's own ball plate, for comparison | $449 to $499 | Listings read 2 December. It covers 97 mm |
| The CUDA toolkit (Y54) | Nothing | A free download from NVIDIA |
| Bluetooth for the turntable | Nothing here | This computer has it. A client's computer without it needs a USB adapter, a few dollars |
| An AMD chip to measure Y58 on | Nothing | Your Steam Deck, and your powered USB-C hub with a USB 3 port for the scanner (both in hand, 3 December) |
| A desktop AMD card, for its speed | Not planned | Only if a client needs a desktop AMD card's figures |
| An Intel card; other Revopoint scanners (Y96) | Nothing planned | Tried only on what you or a client already have |
| Code signing, licensing | Not counted | On hold |

So the spend that is decided is under $200, and the rest is time.

## What needs your hands, and when

I cannot hold the scanner, so part of the work is yours. It is listed here so
that the scanner's time can be booked in a few sittings. The times are my
guesses.

| When | What you do | About | For |
|---|---|---|---|
| Sitting 1, phase 0 | Plug the scanner in by its cable, switch it on and leave it so. Find the papers that came with it (a certificate, the board's values) and photograph its labels | 20 minutes; it then stays plugged in for the day | Y3, Y4, Y9, Y84, Y105 |
| Sitting 1 | Switch the turntable on beside the computer, connect it in Revo Scan once, then let it go | 20 minutes | Y100 |
| Sitting 1 | A short scan in Revo Scan in each mode: cross, parallel, single line, full-field, turntable; once on markers and once on global markers | 1.5 hours | Y5 |
| Sitting 1 | The scanner on its battery grip: once on its own hotspot, once on your network | 30 minutes | Y7 |
| Next sitting (step 1 of "Next, in order") | With the reader built: the board flat at 30 cm, then tilted, then a part on markers. Each scanned in Revo Scan in each mode, Revo Scan closed, and left untouched while the app records a few seconds. Then Revo Scan's accuracy check on the board while the cable is recorded, and a photograph of the board's back and label | 1 hour | Y112, Y113, Y114, Y105, Y5 |
| Sitting 2, phase 0 | After ten minutes' warm-up, the calibration board scanned five times in each laser mode | 2 hours | Y8 |
| Any day | Send the lawyer the four questions; say yes or no to the CUDA download; answer the open decisions, the first above all |  | Y2, Y54 |
| When the parts have come | Make the two bars and their plate, then leave them a week | An evening | Y90 |
| Sitting 3 | The bars on their plate scanned five times in each laser mode, then once in each of seven positions | 3 hours | Y8, Y86 |
| Phase 2 | Scans made badly on purpose in Revo Scan: a hand over the cameras, a fast sweep, out of range, a marker moved, the part turned over | 1.5 hours | Y59, Y71 |
| With the turntable connected | Stay by the table, a part on it, while each row of its parity table is tried | 1 hour | Y101, Y102 |
| Phase 3 | The scanner on the desk for weeks, and someone in the room whenever the laser is on | Throughout | Y23 onward, Y105 |
| When Y58 and Linux are tried | The Steam Deck in desktop mode on the network, so the app and the helper can be copied to it and run; later the scanner plugged into it through a hub | An hour to set up, then as tried | Y58, Y23 |

So phase 0 asks about eight hours of you at the scanner, in three sittings,
besides making the bars. Everything else in it I can do with the scanner left
plugged in.

## Decisions for you

1. **May phase 0 look inside? Decided, 2 December: yes, for your own use.**
   The frames file is read on copies (Y6), and what the scanner and Revo Scan
   exchange on this computer is recorded (cable and Wi-Fi; and what Revo Scan
   sends the turntable over Bluetooth, if its users' notes do not hold for
   yours). Nothing built on either goes to a client before the lawyer has read
   it (Y2). The lines further up stand as before: nothing of Revopoint's
   programs is taken apart, and its scrambled settings table stays unread.
2. **Route 3 with no word from Revopoint. Answered, 3 December:** go on,
   as I read your word that day ("I need it to be feature complete … main
   goal is to get it working perfectly"). For your own use; clients wait on
   the lawyer (Y2). Say if you meant otherwise.
3. **The bar for our own points. Decided, 2 December:** the scanner's
   stated accuracy, shown on certified objects, and no worse than Revo
   Scan the same day. Until then a route's scans are marked "trial".
4. **Phase 5 now? Settled by the work:** most of it is built (24 December).
5. **A phone as a second screen (Y44)?** It means the service answering on
   the network. I would leave it out until asked for. **Decided, 25 December:
   no for now.**
6. **Linux. Answered, 3 December:** needed, because Revo Scan has no Linux.
   Route 3 is built and tested on Windows and Linux together from Y23.
7. **The name.** "Scan" is used here for the new place in the window.
8. **Which cards. Decided, 2 December; changed 3 December:** CUDA first,
   on NVIDIA cards, which are what you have; AMD cards needed too (Y58,
   first priority), claimed once measured on one; Intel's if possible.
9. **The bar for tracking.** The five figures in the tracking section are
   mine. Say if any should be harder or easier; they decide when tracking
   counts as done.
10. **Reference objects. Answered, 2 December:** the standard edition, with
    the board and no ball plate; you will make two calibration bars (Y90),
    carbon-fibre tubes with a ceramic ball on each end, with their plate and
    case for under $200. Still open: a way to rule 1, none of which fits under
    the $200: micrometers over the balls, a certified gauge block of about 100
    mm, or the bars measured once by a lab. Without one, the app can show
    "unchanged" and "as good as Revo Scan", not "within the stated accuracy".
    Also open: scanning spray bought now, or only if the balls glint.
11. **The turntable on its users' published commands. Decided, 2 December:**
    yes, in your words "Write our own code but keep features in parity". So
    the commands its users published are tried on your table (Y100); the code
    is ours, none of theirs; and what Revo Scan or those users' tools do with
    the table is matched (the turntable's parity table). One row is left out
    by your word the same day: Revo Scan's capture key is not pressed for you,
    so a shot at each stop waits for the app driving the scanner. Still mine,
    not yours: clients wait on the lawyer's read for this as for the rest
    (Y2).
12. **Reading the scanner before Y10? Answered, 3 December:** yes, by the
    same word. Y108 and Y109 are step 1 of "Next, in order".
13. **What may be sent to the scanner. Changed, 3 December,** as I read
    "dont be afraid to use and test that knowledge": a command Revo Scan was
    seen to send, with a value it used, may be tried without asking for
    each. That includes reading the calibration files as Revo Scan reads
    them at every connect. Still never: making the scanner's system
    writable, writing or making any file or folder on it, the activation
    file, the Wi-Fi files, raw bytes to the laser driver, firmware. Each
    command tried is written down with what it did. Say if you would rather
    still be asked each time.
14. **A full calibration in Revo Scan, to be watched (Y113)?** It replaces
    the calibration of 18 November in the scanner, and the app could not
    put the old one back. My suggestion: record the accuracy check now, and
    a full calibration only when the check says one is due.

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
- Accuracy:
  [the ball plate](https://www.matterhackers.com/store/l/revopoint-accuracy-verification-ball-plate/sk/MNEA1M26),
  [ball plate measurement, step by step](https://forum.revopoint3d.com/t/revopoint-metroy-ultra-3d-scanner-ball-plate-measurement-tutorial/42733),
  [an owner's 0.02 mm](https://forum.revopoint3d.com/t/need-help-with-metro-y-ultra-cmm-scanner-accuracy/43389),
  [an owner's struggle](https://forum.revopoint3d.com/t/struggling-with-accurate-measurements/42869),
  [a review of the one-click check](https://3dvf.com/en/redaction/revopoint-metroy-ultra-3d-scanner-0-015mm-accuracy-one-click-verification/)
- Tracking as users find it (Revopoint's forum):
  [no undo after a loss](https://forum.revopoint3d.com/t/how-to-delete-bad-data-after-lost-tracking/41903),
  [undo asked for](https://forum.revopoint3d.com/t/metrox-undo-button/31344),
  [markers misread](https://forum.revopoint3d.com/t/metrox-global-marker-scanning-and-marker-detection-issues/36930),
  [laser mode wants more markers](https://forum.revopoint3d.com/t/metrox-laser-mode-tracking-issues/35798),
  [frames kept while lost](https://forum.revopoint3d.com/t/ignoring-images-by-meshing-generated-while-tracking-loss-in-continous-mode/31013),
  [full-field loses its bearings](https://forum.revopoint3d.com/t/metrox-full-field-lose-orientation/40636),
  [Wi-Fi frame rate](https://forum.revopoint3d.com/t/serious-problems-and-feedback-about-the-revometro-program/42821),
  [Revopoint's own advice](https://forum.revopoint3d.com/t/revotips-how-to-avoid-tracking-loss/24928)
- Tracking in other programs:
  [Artec Studio, scanning](https://docs.artec3d.com/as/20/en/scan.html),
  [Shining, resuming](https://docs.shining3d.com/einscan-libre/1.0.0/en-us/s-resume-scanning/),
  [Shining Flip Scan](https://docs.shining3d.com/freescan/2.2.0/combo/en-us/flipscan/),
  [Shining Rigil's claims](https://www.einstar.com/blogs/news/super-hybrid-alignment-nbsp-amp-ai-powered-tracking-upgrade-einscan-rigil-series-go-to-next-level),
  [Creality, markers](https://wiki.creality.com/en/3d-scanner/tutorials/general/marker),
  [Creaform, dynamic referencing](https://www.creaform3D.com/sites/default/files/assets/technological-fundamentals/wp_dynamic-referencing-in-3d-optical-metrology.pdf)
- Methods the tracking rests on:
  [finding a place from a pattern of points](https://arxiv.org/abs/0910.2233),
  [a marker map solved together (Ceres)](http://ceres-solver.org),
  [loops closed with robust links](https://openaccess.thecvf.com/content_cvpr_2015/html/Choi_Robust_Reconstruction_of_2015_CVPR_paper.html),
  [frames held back and placed later](https://arxiv.org/abs/1604.01093),
  [which directions a shape pins down](https://arxiv.org/abs/2211.16335),
  [a wrong fit seen by what it passes through](https://www.ri.cmu.edu/publications/fully-automatic-registration-of-multiple-3d-data-sets/),
  [a view smoothed with no lag](https://gery.casiez.net/1euro/)
- Other programs' scanning features:
  [Creality quality colours](https://wiki.creality.com/en/3d-scanner/crealityscan/quality-color),
  [Creality local detail](https://wiki.creality.com/en/3d-scanner/crealityscan/local-detail-scanning),
  [Creality cutting plane](https://wiki.creality.com/en/3d-scanner/crealityscan/clip-plane),
  [Shining FreeScan settings](https://docs.shining3d.com/freescan/2.0.1/combo/en-us/scanparameters/),
  [3DeVOK](https://www.3d-scantech.com/ireal-3d-v3-upgrade-highlights/),
  [Creaform HandySCAN EVO](https://www.creaform3d.com/en/products/portable-3d-scanners/handyscan-3d-evo-series/technical-specifications),
  [Scantech KSCAN-Magic](https://www.3d-scantech.com/product/kscan-magic-composite-3d-scanner/),
  [ZEISS T-SCAN hawk 2](https://www.zeiss.com/metrology/en/about-us/newsroom/2023/t-scan-hawk-2.html),
  [Polyga FlexScan3D](https://www.polyga.com/flexscan3d/)
- Other programs' users:
  [voice feedback](https://forum.revopoint3d.com/t/voice-feedback-for-revoscan/30320),
  [edit before fusion](https://forum.revopoint3d.com/t/feature-request-ability-to-remove-edit-point-cloud-before-fusion/42883),
  [multi-exposure](https://forum.revopoint3d.com/t/depth-stacking-at-auto-turntable-mode/32170),
  [remember my choice](https://forum.revopoint3d.com/t/more-qol-requests-remember-my-choice/43897),
  [Einstar: mixed resolution](https://forum.einstar.com/t/dynamic-resolution/2181),
  [Einstar: work lost](https://forum.einstar.com/t/why-is-this-software-so-bizarre-and-unstable-and-how-on-earth-do-you-save-any-work-in-progress/2044),
  [Creality: no recovery](https://forum.creality.com/t/what-am-i-doing-wrong/34904)
- Others' SDKs, for comparison:
  [Artec Scanning SDK](https://docs.artec3d.com/sdk/2.0),
  [Scantech](https://www.3d-scantech.com/faqs/)
- Reference balls and their reflections, read 2 December:
  [ZEISS, ceramic reference sphere on an M6 shaft](https://shop.metrology.zeiss.com/reference-sphere-dk-25-zid600332-8445-000),
  [Hexagon, matt white ceramic spheres, one sold for laser scanners](https://shop.hexagonmi.com/emea/en_AT/EUR/c/cmm-artefacts),
  [laser range measurement of marble: light sinking in shifts the reading](https://www.prip.tuwien.ac.at/legacy/oldwww.prip.tuwien.ac.at/cvch07/download/download/lectures/An%20Assessment%20of%20Laser%20Range%20Measurement%20of%20Marble/index.pdf).
  No figure was found for ceramic balls under a blue laser.
- CNC Kitchen's home-made ball bars, read 2 December:
  [Raptor Pro against MetroY Pro, 2026](https://www.cnckitchen.com/blog/creality-raptor-pro-vs-revopoint-metro-y-pro),
  [ten scanning tips, 2024](https://www.cnckitchen.com/blog/3d-scanning-tips-creality-raptor);
  [Einstar's 650 mm matte ball bar](https://eu.einstar.com/products/650mm-matte-ball-bar).
- Revopoint's ball plate, read 2 December:
  [the ball plate](https://www.revopoint3d.com/products/ball-plate).
  The case and tube prices in the bar's notes are from search listings of
  that day and are for the buying agent to confirm.
- The turntable, read 2 December:
  [asked for apart from Revo Scan, 2022](https://forum.revopoint3d.com/t/dualaxis-turntable-as-standalone/17584),
  [its programming removed, asked for since 2023](https://forum.revopoint3d.com/t/programming-dual-axis-turn-table/22126),
  [a user's controller run beside Revo Scan](https://forum.revopoint3d.com/t/revopi-wa-to-control-the-turntable-and-revoscan-simultaneously/25583),
  [stop and shoot asked for](https://forum.revopoint3d.com/t/dual-axis-turntable-with-autoshot-function/24040),
  [what Revo Scan 6 does with it](https://forum.revopoint3d.com/t/dual-axis-turntable-control-question/44050),
  [the users' web controller, GPL-2.0, archived 29 November 2026](https://github.com/eXplOiD1/Revopoint-Dual-Axis-Turntable-webbased-Controller),
  [the users' Android app](https://forum.revopoint3d.com/t/android-dual-axis-turntable-controller-app-v-5-8-android-5-1-to-13/17815),
  [step, scan, step asked for](https://forum.revopoint3d.com/t/the-dual-axis-turn-table-does-revopoint-app-step-scan-step-scan/25567).
  How it is connected in Revo Scan is in the accessories page above.
- Calibrating, the board and owners' reports, read 3 December:
  [MetroY series manual, calibration](https://revopedia.revopoint3d.com/en/MetroYSeries/Usermanual),
  [Revo Metro manual](https://revopedia.revopoint3d.com/en/Revometro/Usermanual),
  [calibration faults](https://revopedia.revopoint3d.com/en/FAQ/4CalibrationIssues),
  [the board sold separately](https://www.revopoint3d.com/products/calibration-board-metrox),
  [a calibration that would not save to the scanner](https://forum.revopoint3d.com/t/metrox-and-revo-scan-5-6-9-calibration-fails-at-sending-data-to-scanner-everytime/40583),
  [a new Ultra failing its check](https://forum.revopoint3d.com/t/new-metroy-ultra-not-calibrating-or-tracking/43006),
  [the "too hot" warning](https://forum.revopoint3d.com/t/metroy-ultra-temperature-problem/42900),
  [a ball plate 0.02 mm out](https://forum.revopoint3d.com/t/need-help-with-metro-y-ultra-cmm-scanner-accuracy/43389),
  [3DVF's review](https://3dvf.com/en/redaction/revopoint-metroy-ultra-3d-scanner-0-015mm-accuracy-one-click-verification/).
  Revopoint's help page on when to calibrate refused to open and was not
  read. The board's grid and flatness are published nowhere found.
- Revo Scan's and Revo Metro's update notes of 2026, read 3 December:
  [earlier versions](https://www.revopoint3d.com/pages/previous-versions-download),
  [tilt programmes asked for](https://forum.revopoint3d.com/t/44050),
  [several scans in one project asked for](https://forum.revopoint3d.com/t/44546),
  [fusion deleting real data](https://forum.revopoint3d.com/t/43909).
  No firmware notes are published for the MetroY Ultra.
