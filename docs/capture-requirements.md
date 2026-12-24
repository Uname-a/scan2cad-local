<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Scanning in the app: the requirements

Written 2 December 2026, on the branch `revopoint-capture`, in `dev` since. What the work
planned in `CAPTURE.md` must do, as numbered requirements, each with how
it is shown to be met and the plan items that answer it. The plan says how
and in what order; this page says what, and when it counts as done.

**How to read it.**

- **From.** "You" with the date means you asked for it in those words.
  "Derived" means I drew it from what you asked; say if one is wrong.
- **Weight.** *Must*: the work is not done without it. *Should*: wanted,
  and planned, but the rest stands without it. *Later*: kept in view, not
  promised.
- **Shown by.** The test or measurement that settles it. A figure marked
  "proposed" is mine and waits on your word (the decisions at the end).
- **Items.** The `Y` numbers in `CAPTURE.md`.

Written before any of it was built; `CAPTURE.md` says of each item what is.

**The priority changed on 6 December 2026:** section 14 goes first, and
the requirements for driving the scanner from the app (REQ-5, sections 12
and 13, and all that hang on them) are set aside until taken up again.

## 1 · Purpose

| Id | The app must | From | Weight | Shown by | Items |
|---|---|---|---|---|---|
| REQ-1 | Take a part from the scanner to a CAD part and an inspection report in one program, with no other program opened by hand and no file exported by hand | You, 2 Dec: "the full scan to cad in the same app" | Must | A part scanned, cleaned, meshed, modelled and inspected with the window never left | Y11, Y12, Y41 |
| REQ-2 | Take its data straight from the Revopoint MetroY Ultra | You, 2 Dec: "direct data from device" | Must | Met in three steps, each a requirement below: REQ-3, REQ-4, REQ-5 | |
| REQ-3 | Take over a scan from Revo Scan 6 the moment it is fused, read-only, with its settings and markers | Derived: the first step of REQ-2, and useful by itself | Must | A scan fused in Revo Scan appears in the window within seconds, with no export | Y5, Y11 to Y17 |
| REQ-4 | Build the point cloud itself from the frames Revo Scan saved, at any point distance from 0.05 mm | Derived: the second step | Should; the frames file is readable (Y6, 2 December) | The app's cloud laid over Revo Scan's from the same frames | Y6, Y18 to Y22, Y71 |
| REQ-5 | Drive the scanner itself: connect, preview, laser and full-field modes, markers, a live cloud, the turntable | You, 2 Dec: "a cloud point capture and meshing software, that works with the Revopoint scanners" | Must, after the go or no-go of Y10 | A laser scan on markers made with Revo Scan not running | Y23 to Y40 |
| REQ-6 | Clean and mesh what it captures | You, 2 Dec: "capture and meshing" | Must | Already built: `CLEANUP.md`, K1 to K40 | |
| REQ-7 | Do what Revo Scan 6 does when scanning | You, 2 Dec: "employ all the features revoscan 6 has" | Must, but for the rows marked out | Every row of the table "Parity with Revo Scan 6.4.5: scanning" met or marked out with its reason | The table in `CAPTURE.md` |
| REQ-8 | Do what Revo Measure does | You, 2 Dec: "and also revo measure" | Must, but for the rows marked out | Every row of the table "Parity with Revo Measure 2026.0.3" | Y45 to Y53 |
| REQ-9 | Carry the features users of other makers' programs have or ask for | You, 2 Dec: "look for any other wanted feature from the compeditor's software that can be added" | Should | The table "Wanted in other programs, and added" | Y72 to Y83 |

**Marked out of REQ-7 and REQ-8, with the reason:** firmware updates (this
app never writes to the scanner); texture maps and 3D Gaussian splats;
CAD formats that need a bought reader (Parasolid, ACIS, JT, SolidWorks,
Inventor, CATIA, NX, Creo, Solid Edge); IGES, on hold by your decision of
17 November; anything that is other scanners' hardware.

## 2 · Connections

| Id | The app must | From | Weight | Shown by | Items |
|---|---|---|---|---|---|
| REQ-10 | Connect to the scanner by USB cable | You, 2 Dec: "connect to the scanner via wired" | Must | Found when plugged in; lost and found again with no restart | Y3, Y23 |
| REQ-11 | Connect over the scanner's own Wi-Fi network (Host, "AP mode") | You, 2 Dec: "ap modes" | Must | A scan made over the hotspot | Y7, Y24 |
| REQ-12 | Connect to the scanner as a device on the local network (Client) | You, 2 Dec: "wifi client mode (the scanner is a device on the lan network)" | Must | The scanner found on the network by itself or by a typed address; a scan made with the PC keeping its internet | Y7, Y24 |
| REQ-13 | Set the scanner's Wi-Fi mode, network name, password and region | Derived, from Revo Scan's own settings | Must | Each changed from the app and seen on the scanner | Y24 |
| REQ-14 | Keep scanning when Wi-Fi drops frames, and show the frame rate and the loss | Derived, from users' reports of Wi-Fi halving the frame rate | Must | Tracking held with half the frames dropped at random (REQ-27) | Y24, Y65 |

With the bridge (REQ-3) all three connections work from the first day,
since Revo Scan makes the connection. The turntable's own connection, over
Bluetooth, is in section 11.

## 3 · Speed and the graphics card

| Id | The app must | From | Weight | Shown by | Items |
|---|---|---|---|---|---|
| REQ-15 | Do its heavy sums on the graphics card | You, 2 Dec: "plan on using gpu acceleration" | Must | Each step in the table "The graphics card" runs on the card | Y54, Y55 |
| REQ-16 | Use NVIDIA cards through CUDA | You, 2 Dec: "focus on cuda … I only have access to nvidia gpus" | Must | Built and measured on an RTX 5070 Ti | Y54, Y55 |
| REQ-17 | Work on a computer with no usable NVIDIA card, slower, and say so | Derived: clients' computers vary | Must | Every step's processor twin gives the card's answer within 0.001 mm | Y55, Y56 |
| REQ-18 | Use AMD cards too; Intel's if possible | You, 2 Dec: "if possible allow any makers card"; 3 Dec: needed, "there is no native support for Linux or amd" | Must for AMD, claimed only once measured on an AMD card; Intel later | The same test as REQ-17, on an AMD chip: your Steam Deck, on Linux | Y58 |
| REQ-19 | Keep up with the scanner: 90 frames a second on the card | Derived, from the scanner's stated speed | Should; the figure is fixed by Y54 | Pictures a second through the whole chain, on a recorded scan | Y54, Y28 to Y31 |
| REQ-20 | Share the card with a local AI model without either failing | Derived: the app already runs models on the card | Must | A live scan started with a model loaded | Y56 |

## 4 · Tracking

You, 2 Dec: "really focus on making tracking work smoothly and self
healing". The figures are proposed (decision 9) and are measured on the
tracking bench (Y59), which runs with no scanner.

| Id | The app must | Weight | Shown by | Items |
|---|---|---|---|---|
| REQ-21 | Never put a frame in the cloud that it could not place | Must | No frame recorded while lost reaches the cloud, in any bench scan | Y61, Y62 |
| REQ-22 | Find its place again anywhere on what is already scanned, not only where it was lost | Must | With four known markers in view, held again within 0.25 s, wherever on the part | Y60 |
| REQ-23 | Never take up again in a wrong place; where two places fit equally, wait and say what would settle it | Must | No wrong place accepted in any bench scan, look-alike marker layouts among them | Y61, Y66 |
| REQ-24 | Keep frames it cannot yet place, and place them when it can | Must | The far side of a part scanned before the two sides meet joins by itself | Y62 |
| REQ-25 | Find misplaced frames afterwards and put them right or set them aside, each as a step that can be undone | Must | Bench scans with frames misplaced on purpose come out mended | Y63, Y71 |
| REQ-26 | Not let error pile up along a scan | Must | Round a loop of one metre, the end meets the start within what Revo Scan reaches on this scanner | Y64 |
| REQ-27 | Hold when frames are dropped, the hand moves fast, or the distance leaves its range | Must | Held with half the frames dropped at random | Y65 |
| REQ-28 | Feel smooth: the view never jumps and follows the hand closely | Must | Under 50 ms from picture to point on the screen; no visible jump | Y65 |
| REQ-29 | Let any stretch of frames be taken out and put back, in every mode, at any time | Must | A stretch removed after 10,000 frames, and restored | Y31, Y63 |
| REQ-30 | Resume after a pause, after finishing, on another day, or after the program closed | Must | Each of the four tried on the bench | Y68, Y72 |
| REQ-31 | Let the part be turned over and scanning go on | Must | Two sides joined by three shared markers, or by shape | Y68 |
| REQ-32 | Check the marker layout and show what is wrong on the part | Must | Rows, look-alike groups, dots too close and too few each caught | Y66 |
| REQ-33 | Notice a marker that moved or a part that slipped | Should | A dot moved mid-scan is dropped and named | Y67 |
| REQ-34 | Know when a part's shape does not hold the pose, and say where a marker is needed | Should | A flat, a tube and a ball in full-field: no sliding accepted | Y69 |
| REQ-35 | Track on the turntable without being misled by the still background | Should | A turntable scan with a cluttered background | Y70 |
| REQ-36 | Lose nothing in a crash, a pulled cable or a power cut | Must | The program killed mid-scan; the scan opens again and resumes | Y72 |

## 5 · Accuracy

You, 2 Dec: "Make sure it can match the scanners stated accuracy".

| Id | The app must | Weight | Shown by | Items |
|---|---|---|---|---|
| REQ-37 | Reach the scanner's stated accuracy of one frame: 0.015 mm | Must | A precision ball and the board's flat, single shots | Y85, Y86 |
| REQ-38 | Reach its stated repeatability of one frame: 0.01 mm | Must | The same, thirty times | Y85, Y86 |
| REQ-39 | Reach its stated accuracy over a volume: 0.015 + 0.04 mm × L (L in metres), so 0.021 mm at 150 mm and 0.033 at 450 | Must | The calibration bars' lengths, in seven positions | Y64, Y86, Y90 |
| REQ-40 | Fuse down to the scanner's stated 0.05 mm point distance | Must | Fine detail of a known size | Y19 |
| REQ-41 | Be no worse than Revo Scan on the same scanner, the same object, the same day, beyond what repeating a scan varies by | Must | Y8's yardstick, scanned both ways | Y8, Y86 |
| REQ-42 | Mark a route's scans "trial", in the window and on every report, until REQ-37 to REQ-41 are shown for it | Must | The mark is there, and goes only on a passed check. *There since 24 December for scans fused here from the frames (Y107); no route has passed yet* | Y86, Y89, Y107 |
| REQ-43 | Lose no accuracy in its own steps: a "measuring" cleanup that moves no point, and every step that does move points saying by how much | Must | A scan of the bar measured before and after cleanup | Y89 |
| REQ-44 | State on every inspection report the scanner's last check and its error, and report a dimension closer to its limit than that error as "cannot be told" | Must | A report with a dimension inside the error band | Y89 |
| REQ-45 | Claim no more than the reference object can prove: "unchanged" and "as good as Revo Scan" with a bar known only from the scanner; "within the stated accuracy" only with a certified length behind it | Must | The report's wording for each kind of reference object | Y86 |

Plainly: that our own reading of the pictures reaches these figures cannot
be promised beforehand. What is promised is REQ-42: nothing is called
accurate until it has measured so. Revopoint does not say by which
standard its figures are measured; the checks follow the published method
for optical scanners (VDI/VDE 2634 part 3).

## 6 · Calibration

You, 2 Dec: "have a way to calibrate accuracy".

| Id | The app must | Weight | Shown by | Items |
|---|---|---|---|---|
| REQ-46 | Check accuracy on a scan of a reference object from any route: ball spacing, ball size and form, flatness, a length; pass or fail against the stated figure | Must | The check run on a Revo Scan scan of the bar | Y86 |
| REQ-47 | Give a dated report of each check and keep the scanner's checks over time, with a reminder when the last is old | Must | A PDF, and a chart of several checks | Y86 |
| REQ-48 | Keep reference objects by name: their values, how well they are known and where from, their material and date | Must | The bar and the board entered and used | Y86 |
| REQ-49 | Correct a scanner's lengths from a check, per axis and over the volume, kept per scanner and named on reports; refused where the object is not good enough | Must | A scan made 0.02 % long on purpose comes out right | Y87 |
| REQ-50 | Use the scanner's own factory calibration | Must | Read from the scanner, residuals on the board shown | Y27 |
| REQ-51 | Calibrate the scanner itself: the board, the two cameras, the laser planes, guided, with the check run before and after | Must, in the direct route | A calibration made here passes REQ-37 to REQ-41 | Y38 |
| REQ-52 | Keep its calibrations on this computer per scanner, never write one into the scanner, and let an earlier one be gone back to | Must | Revo Scan works unchanged after a calibration here | Y38 |
| REQ-53 | Take temperature into account: the scanner's against its calibration temperature, with a warning past ±2 °C; the part's own, brought back to 20 °C on reports | Should | A steel part measured warm reads as at 20 °C | Y88 |
| REQ-54 | Time the warm-up and remind when a calibration is old | Must | The reminders appear | Y27 |
| REQ-94 | Keep reflections out of a reference ball's fit: leave out the points next to its shaft and the plate, throw out and count the points that do not belong, report each ball's diameter and roundness against its certificate, and not count a ball that reads wrong by more than the scanner's stated error | Must | A scan of the bar with false points put in under a ball: the centre does not move, the ball is named | Y86 |

## 7 · The reference objects

You, 2 Dec: "I only have the standard version but I can make a calibration
bar". So the objects are the scanner's calibration board and a bar, or
two, made by you. The making and the buying list are in
`docs/calibration-bar.md`; these are the values a bar must meet.

| Id | The calibration bar must | Value | Why |
|---|---|---|---|
| REQ-55 | Give a short and a long length | Two bars with a ball on each end, centres 150 and 450 mm apart, each within ±1 mm | The stated error grows with length; the true values are measured afterwards |
| REQ-56 | Use precision balls | Ø20 mm (up to 25.4), round within 0.003 mm: a bearing ball of grade 25 or better, or a reference sphere with its certificate | The centre is found from the surface; an out-of-round ball moves it |
| REQ-57 | Have balls the laser reads cleanly | Matt for choice. A polished white ceramic ball is accepted on trial: the scanner must read its true diameter and roundness (REQ-94), or it gets an even coat of scanning spray at each check. Not dark, not plastic, not printed | Gloss gives a glint and gaps; blue laser light sinks into plastic |
| REQ-58 | Leave each ball in view | At least 90 % of its surface clear (93 % for a 20 mm ball on a Ø10 edge), and 40 mm clear of the plate | A ball fitted from a small cap is poorly known |
| REQ-59 | Seat each ball on the body, not on glue | On the tube's own inner edge, touching all round. Epoxy holds, it does not place | Glue creeps as it ages |
| REQ-60 | Hardly change with warmth | Carbon-fibre tube, your choice of 2 December: at most 0.001 mm per degree over 450 mm, so its temperature need not be read at a check | The whole allowance at 450 mm is 0.033 mm |
| REQ-61 | Be stiff | Pultruded round tube, Ø12 with a bore of 8 to 10 mm, or stiffer, carried on saddles 100 mm in from its ends: sag under its own weight below 0.005 mm | Sag tilts the balls and moves the centres |
| REQ-62 | Be held without strain | Gripped at one saddle only; at the other it merely rests | What holds it must not stretch or bend it |
| REQ-63 | Not move against its markers during a scan | On saddles fixed to a stiff, flat, matt plate of 420 × 300 mm that carries the dots. Aluminium composite does; carbon fibre is not needed, since the plate sets no length | Tracking rests on the markers |
| REQ-64 | Carry markers the scanner can use | 6 mm dots, 40 to 60 mm apart, scattered, none in rows, none on a ball or within 15 mm of one; four raised 20 to 50 mm | See REQ-32 |
| REQ-65 | Be stable before it is valued | A week after bonding, in the room it is used in | Epoxy settles for days |
| REQ-66 | Have its lengths repeat | Five scans within 0.005 mm of each other | More means something moves |
| REQ-67 | Carry a name | Scribed on the tube: BAR-S, BAR-L | So its values are never given to another bar |
| REQ-93 | Have nothing glossy near a ball | Tube, shafts or posts, and plate matt; each ball at least 40 mm clear of everything but its own tube, shaft or post | Laser light bounced off a neighbour puts false points on the ball. Your worry of 2 December |
| REQ-95 | Cost under $200 | Bars, plate and rugged case together, delivered. Micrometers, certified spheres and a laboratory are outside it | You, 2 Dec: "Cost needs to be under 200$" |
| REQ-96 | Pack into one rugged case | Inside at least 450 × 320 × 130 mm; hard shell, sealed lid, cubed foam; the bars in their own foam layer with nothing touching a ball | You, 2 Dec: "Include design so I can buy a rugged case for it" |

**How well its lengths must be known, for what claim** (REQ-45):

| Known from | To about | Claim it supports |
|---|---|---|
| The scanner itself, straight after a calibration that passed | The scanner's own error | "Unchanged since", "as good as Revo Scan" |
| A certified 100 mm gauge block with a ball on each end face, scanned beside it | 0.005 to 0.01 mm at 450 mm | "Within the stated accuracy", to that margin |
| Micrometers over the balls, at a known temperature | 0.007 mm at 150 mm, 0.013 mm at 450 mm (my reckoning) | "Within the stated accuracy", to that margin |
| A calibration lab, with a certificate | 0.003 mm or better | "Within the stated accuracy" |

## 8 · Lines not crossed

| Id | The app must not | From |
|---|---|---|
| REQ-68 | Ship, load or take apart any of Revopoint's program files | Derived: its licence grants install, use, display and run only |
| REQ-69 | Decode Revopoint's scrambled settings table | Derived: scrambled on purpose |
| REQ-70 | Write firmware, or anything else, into the scanner | Derived |
| REQ-71 | Forge an answer the scanner expects from Revopoint's program. If it asks for one, the direct route stops | Derived |
| REQ-105 | Write firmware into the turntable, or take any code from its users' published controller, which is under the GPL. Only the facts it shows are used | You, 2 Dec: "Write our own code"; the firmware line derived |
| REQ-107 | Press Revo Scan's keys or buttons for the user. It is started and its files are read; its window is not worked | You, 2 Dec: "Leave it out", of the capture key pressed at each turntable stop |
| REQ-72 | Write to a Revo Scan project. They are read, on copies where the frames are concerned | Your rule of 2 December for the test scans |
| REQ-73 | Depend on an answer from Revopoint. It is not asked | You, 2 Dec: "remove the write to revopoint task" |
| REQ-74 | Go to a client built on what was learned by looking inside the frames file or the scanner's traffic, before a lawyer has read it | Derived: the app goes to clients. You allowed the looking itself on 2 December, for your own use (decision 1) |
| REQ-75 | Bring the engine (Banana Scan, AGPL) under any licence check, or put this work's code inside it | Standing rule |

## 9 · The rest

| Id | The app must | From | Weight | Items |
|---|---|---|---|---|
| REQ-76 | Bring every scan in as a cleanup job, whatever the route, so nothing after it changes | Derived | Must | Y11 |
| REQ-77 | Keep every change to a scan as a step that can be switched off, changed and undone | Derived, from the cleanup's own rule | Must | Y21, Y63 |
| REQ-78 | Stay one click for Simple, with every tool and number for Engineer | Derived, from the app's two levels | Must | Y41 |
| REQ-79 | Say plainly when a Revo Scan version writes a project it does not know, and not guess | Derived | Must | Y17 |
| REQ-80 | Run on Windows; on Linux for the direct route, from its first item | You, 3 Dec: "there is no native support for Linux"; decision 6 | Must, both | Y23 |
| REQ-81 | Have every new text in the app's nine languages | Standing rule | Must | |
| REQ-82 | Be testable with no scanner on the desk: recorded and made-up scans | Derived | Must | Y59, Y85 |
| REQ-83 | Not lower the reference bench's scores for a scan that came through any of this | Standing rule | Must | |

## 10 · Added from a look over the plan

On 2 December I listed what the plan lacked and you said to add it. None
is in your own words, so each is "Derived"; say if one should go.

| Id | The app must | Weight | Shown by | Items |
|---|---|---|---|---|
| REQ-84 | Show where a scan is too thin, noisy or incomplete for the model, and take a further scan of only those places into the same scan, rebuilding the model only there | Should | A scan with a patch cut out comes back whole after one further scan | Y91 |
| REQ-85 | Give every measured dimension its own ±, from its points, their scatter, how much of the feature was seen and the scanner's last check, and use it for "cannot be told" (REQ-44) | Should | On made-up scans the stated ± covers the true value 95 times in 100 | Y94 |
| REQ-86 | Chart each dimension across parts of one kind, and warn of drift before a part fails | Should | Thirty made-up parts with a drift put in: the warning comes before the first failure | Y92 |
| REQ-87 | Run a repeatability study on the user's own part: several scans, several people, the scatter as a share of each tolerance | Should | A worked example of the published method gives the same figures | Y93 |
| REQ-88 | Propose a marker layout before scanning, from the part's size or its STEP | Should | A proposed layout passes the check of REQ-32 | Y95 |
| REQ-89 | Take scans from other Revopoint scanners through the bridge, and list the models known to work | Later: needs projects from other models | A project of each listed model read and modelled | Y96 |
| REQ-90 | Make a fault report on request, with no scan data or serial number unless ticked and never a password, and send nothing by itself | Should | The file read through; the network watched while it is made | Y97 |
| REQ-91 | Lead a first scan in the window, and let it be practised with no scanner | Should | Someone new to scanning completes a scan from it alone | Y98 |
| REQ-92 | Keep recorded frames within a set limit without ever clearing by itself, and keep the Wi-Fi password only in the system's credential store | Must | The limit reached: the app asks. The password searched for in settings, logs and a fault report: not found | Y99 |

What could go wrong, with what is done in each case, is in `CAPTURE.md`
under "What could go wrong, and what then".

## 11 · The turntable, and a second look over the plan

On 2 December you asked for the turntable's connection and for the whole plan
to be looked over again for fixes, improvements and new features, and then
decided how the turntable is to be driven. REQ-97 and REQ-106 are in your
words; the rest are "Derived", so say if one should go.

| Id | The app must | From | Weight | Shown by | Items |
|---|---|---|---|---|---|
| REQ-97 | Connect to Revopoint's dual-axis turntable over Bluetooth: found by name, picked from a list, joined again by itself the next time, and turned and tilted from the window | You, 2 Dec: "Add the ability to connect to the dual axis turntable revopoint includes" | Must | The table found, connected, turned and tilted from the app with Revo Scan not holding it; found again after the app is restarted | Y100, Y101 |
| REQ-98 | Say plainly why the table cannot be had: switched off or out of reach, held by another program, or no Bluetooth on this computer or it is switched off; and find it again after a loss with no restart | Derived: it serves one program at a time, and not every PC has Bluetooth | Must | Each state brought about on purpose and the message read | Y101 |
| REQ-99 | Never move the table unasked; keep Stop in reach and working at all times; end a programme when the connection is lost; keep to a tilt limit set per part | Derived: a loose part slides at 30° | Must | The connection cut in the middle of a programme: the table is not left running | Y101, Y79 |
| REQ-100 | Run the table through a programme of rounds, each with its tilt, step or steady turn, stops, waits, speed and direction, kept by name; also while Revo Scan does the scanning | Derived: Revo Scan 5 lost this, and its users have asked for it since 2023 | Should | A programme of three rounds at three tilts run to its end, and the scan made meanwhile in Revo Scan taken over by the bridge | Y102, Y33 |
| REQ-101 | Turn the table to where the scan is still thin or unseen, and say when only turning the part over will do | Derived: desk scanners for small parts do it | Should | A made-up part with one side unseen: the next round proposed shows that side | Y103 |
| REQ-102 | Say which program has the scanner when it cannot be opened, and let go of it whenever the app is not scanning, so each scan can go by Revo Scan or by the app with the cable left in | Derived: the cameras serve one program at a time | Must | Revo Scan started and closed while the app runs: each gets the scanner in turn | Y4, Y104 |
| REQ-103 | Have the laser on only while a preview or a scan runs and the window shows it; off when the connection is lost or the helper stops; and never switched on by an outside agent without a person's leave for that session | Derived: once the app drives the scanner the laser is its to answer for | Must | The helper stopped by force with the laser on: it goes out | Y105 |
| REQ-104 | Say when the cable's port is too slow, show the grip's battery where the scanner gives it, and keep the computer awake while a scan runs | Derived | Should | The scanner on a USB 2 port: the app says so | Y23, Y24, Y72 |
| REQ-106 | Do with the turntable everything Revo Scan 6 and the table's users' own tools do with it, in code of our own: turning and tilting by hand, speeds, zero and stop, the angle read back, the ready-made and the listed programmes, the automatic turntable scan with a shot at each stop and its several exposures. Not matched, by your word of 2 December ("Leave it out"): pressing Revo Scan's capture key at each stop | You, 2 Dec: "Write our own code but keep features in parity" | Must; the last two with the direct route | Every row of the table "Parity for the turntable" in `CAPTURE.md` tried on the real table | Y101, Y102, Y33 |
| REQ-108 | Keep, with every inspection report and accuracy check, a record from which it can be made again: the scan and its fingerprint, the scanner and its calibration, the last check and any trim, the cleanup steps, the alignment, the measuring plan, the versions, who and when; and say on a report opened later what has changed behind it | You, 2 Dec: "Add all 4", of my list of that day | Must | A report made again from its record gives the figures printed; a calibration renewed since is named on it | Y107 |

Some of what the looks over the plan added are steps of the work, not things
the app must do, and are in `CAPTURE.md` only: the least certain step tried on
real frames before the go or no-go (Y106); the items' sizes added up, about 54
weeks for the first-priority items; what it costs in money; and what needs
your hands, about eight hours at the scanner in phase 0.

## 12 · Reading the scanner's streams

On 3 December the scanner's streams were read by hand in each mode, and you
asked for the reading to be planned (Y108 to Y110). What was found is in
`docs/capture-usb.md`; these follow from it, so each is "Derived".

| Id | The app must | From | Weight | Shown by | Items |
|---|---|---|---|---|---|
| REQ-109 | Read the scanner's cameras in the mode Revo Scan left them in, sending the scanner nothing, and never open a picture type other than the one that mode uses, since any other resets the scanner to its start-up state | Derived: the reading of 3 December showed the reset | Must | Each of the four modes left by Revo Scan read for a minute: first frame within a second, the mode unchanged, no command in a traffic watch | Y108, Y109 |
| REQ-110 | Set the scanner's mode only with commands seen sent by Revo Scan, with values it used, through the one helper that holds the scanner's command link, with the laser off and the stream stopped first; and never make the scanner's system writable, write or make a file on it, or touch its activation or Wi-Fi files | You, 3 Dec: "dont be afraid to use and test that knowledge", read as decision 13; the never-send list derived | Must, with the direct route | Each mode set from the app and read back: the frames and byte 18 match what Revo Scan's own setting gives | Y110 |

## 13 · Feature complete, and calibrating with the board

Your word of 3 December: "I need it to be feature complete and if possible be
able to calibrate via the calibration plate that was included … main goal is
to get it working perfectly." The steps that follow from it are in
`CAPTURE.md` under "Next, in order".

| Id | The app must | From | Weight | Shown by | Items |
|---|---|---|---|---|---|
| REQ-111 | Do with this scanner everything Revo Scan 6 does with it: every laser mode, full-field, colour, the turntable scan, the presets, range and base, the buttons, templates, all three connections. Each row of the scanning parity table reads "Have" or is marked out with its reason | You, 3 Dec: "I need it to be feature complete" | Must | The parity table in `CAPTURE.md` walked through on the scanner, row by row | Y23 to Y40, Y100 to Y102 |
| REQ-112 | Calibrate the scanner with the board that came with it: an accuracy check that says pass or fail in mm, then the two cameras and the laser lines in guided positions, with the temperature recorded; kept on this computer per scanner, never written into the scanner, and any earlier calibration, the scanner's own included, can be gone back to | You, 3 Dec: "if possible be able to calibrate via the calibration plate that was included"; kept on the computer by REQ-70 | Must, if it can be done as well as the scanner's own; else calibrate in Revo Scan and read the result | A calibration made here passes the same check on the board as the scanner's own, and the bars read the same length with either | Y38, Y111, Y113, Y114, Y27 |
| REQ-113 | Read the scanner's own calibration, cameras and laser lines, and use it for its points until a calibration made here is shown to be as good | Derived: the scanner's calibration was read on 3 December and fits Revo Scan's own points to half a pixel | Must | Our points of a scene against Revo Scan's of the same scene: a median of 0.03 mm | Y111, Y27, Y29, Y106 |

## 14 · Any scanner's captures: clean, align, mesh, convert

Your word of 6 December: "I want focus on cleaning, aligning, and meshing of
imported raw captures from scanner apps like revoscan, crealityscan, einstar
and such, support all file formates and provide all the tools that is
standard in those apps in this one. but also have a very strong auto
conversion." And: "include tools like lasso to clear out errious points or
smart select of items with an invert so you can delete all but the item
selected." The steps are in `CAPTURE.md` under "The order now"; the K items
are in `CLEANUP.md`, phase 7.

| Id | The app must | From | Weight | Shown by | Items |
|---|---|---|---|---|---|
| REQ-114 | Take in what the makers' scanning programs save: Revo Scan's, Creality Scan's and Shining's (EXStar, EXStar Hub, StarVision) exported clouds and meshes, and their projects read where they lie, read-only | You, 6 Dec: "imported raw captures from scanner apps like revoscan, crealityscan, einstar and such" | Must | A scan saved in each program is in the window within seconds; nothing in its project is changed | Y11, Y115, Y116, Y118 |
| REQ-115 | Read and write every file format those programs write or read | You, 6 Dec: "support all file formates" | Must | One file of every format in the formats table, from each program that writes it, read without a fault, colour and normals kept; each written file opened again in the program it is for | K61, K62 |
| REQ-116 | Work from a project's frames before fusion wherever they can be read: checked, mended, fused at a chosen point distance | Derived from "raw captures"; done for Revo Scan 6 | Should; depends on what each project keeps | Each maker's raw state fused here to no worse than its own program's cloud, or written down as not readable | Y18 to Y22, Y71, Y117, Y119 |
| REQ-117 | Offer every tool those programs have for a cloud or a mesh after the scan: cleaning, selecting, aligning, meshing, mesh editing, texture, measuring | You, 6 Dec: "provide all the tools that is standard in those apps" | Must | Every row of the tools table in `CAPTURE.md` reads "Have" or is marked out with its reason, each tried on a scan from the program it came from | K6 to K31, K63, K66, K68 to K73 |
| REQ-118 | Clear stray points by lasso, and select an item by one click so that everything but it is deleted by one more, with an undo | You, 6 Dec: "tools like lasso … or smart select of items with an invert so you can delete all but the item selected" | Must | On the bench's scans with a fixture or table in them: the share of the item kept and of the rest taken by the two presses; the lasso in Simple | K9, K64, K65 |
| REQ-119 | Convert a raw capture to a clean, aligned mesh by one press with no question asked, and on to a CAD part by the flow the app has | You, 6 Dec: "a very strong auto conversion" | Must | On real scans from each maker (proposed): the item kept to 99.5 % of a hand-cleaned copy, 98 % of the rest gone, the mesh within ±0.1 mm of the cloud over 95 % | K23, K24, K38, K67, K74, K76, K78, Y41 |
| REQ-120 | Check its own result after each automatic step, try a failed step another way, and say what it is still unsure of | Derived from "very strong" | Must | Every scan the one press got wrong on the bench is one it said it was unsure of | K75 |

## Still to be decided

These change a requirement's figure or weight. The numbers are the
decisions in `CAPTURE.md`.

| Decision | Touches |
|---|---|
| 5 · A phone as a second screen? | Not a requirement until asked |
| 9 · The tracking figures: harder or easier? | REQ-22, REQ-26 to REQ-28 |
| 10 · Micrometers, a certified gauge block or a lab measurement for the bars? | REQ-45 |
| 13 · What may be sent to the scanner: my reading of your word of 3 December, to confirm or change | REQ-110 |
| 14 · A full calibration in Revo Scan, to be watched? | REQ-112 |
