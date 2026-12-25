<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Scan2CAD Local: work on the graphics card, the plan

**What comes next, across every plan,** is in `FEATURES.md` under "The order now (24 December 2026)"; it goes before the order in this file.

Written 13 December 2026. What in the app can run on the graphics card to
make a run faster, in the order worth doing. Ids `GP1` to `GP25`; `GP26`
and `GP27` (phase 4, the window's own views) were added on 23 December.

**Where it stands** (23 December). Phase 1 is done on NVIDIA: the engine
draws and searches on the card, says so, and moves to software by itself;
every reading of the three bench parts agrees with the processor's to
2e-6 mm (GP6), once a fault in the engine's search on long thin faces was
mended. A cleanup's neighbour searches run on the card too (GP15), and so
does the deviation map's facing search (GP10): the plate's map on the
reference in 1.2 s for 25.2, its whole run in 34 to 40 s for 62. Closing a
large cloud asks the card what is inside (GP17); most of what that item
gained, 222 s to 41, came from work the processor did several times over.
Placing scans on one another stays on the processor (GP16), its search
mended. The repair of a large mesh, which never ended, takes a minute and a
half (GP25), by asking the engine once instead of once a hole.

`engine.json` pinned Banana Scan `e9fc3e7` (23 December, its 0.15.11), and
`7300ac9`, `365280f`, `7d8cde7`, `a37e1fa`, `0d14595`, then `dd93f98` (its 0.16.0), since 24 December (tolerances and alignment, `CAPTURE.md` Y45 and
Y47, one search tree for thickness and deviation, slots and the virtual
caliper; then Extend, four ways to make an element and what a fit rests on;
then surfaces, faces and patterns by hand; nothing of the card in any). All hold that mend (`5ab8a13`) and the
facing search (`564e431`; its pull requests 88 and 89). Benched first, on
`ff3cf8c` and again on `e9fc3e7`, which adds a version number, against the engine before
(`f0d6735` with the mend and the facing search) and against software: the
three parts' results, STEP data and STL files are the same, every reading
within 1.3e-6 mm of software's, and the Revo cleanup job's mesh has the same
figures (that job on `ff3cf8c` alone). **Not in an installed app before the next release.**

Nothing here is next on this computer (`FEATURES.md` has the order): of the
window's own views (phase 4) GP26 is not needed so far and GP27 is built;
the cloud's pictures were clocked and left on the processor (GP18). On others: AMD
and Intel (GP7) on the Steam Deck and the Iris Xe laptop. The test scans
(`testdata/`) are on the computer with the RTX 5070 Ti: the bench runs there.

**What the numbers say** (GP2, GP3). Two things were not as this plan first
said:

- **The desktop app's engine was on the card already.** It runs in a window
  of the app (`desktop/engine-window.cjs`), whose switches never forced
  software. Only the service run on its own forced it, in the headless
  Chrome it starts, and that is the route the bench takes: GP2's numbers are
  software numbers, not the installed app's.
- **On the card a whole run took half the time, not only the deviation.**
  Back to back on 14 December, the same parts and code, only the drawing
  changed: the plate 101.5 s in software and 49.9 s on the card, the cap
  247.2 s and 123.4 s, the same results. The CAD kernel's own calls got
  faster too (the plate's feature adds 6.5 s to 2.3 s, the cap's sketch
  edits 28.2 s to 10.5 s). My reading, not proven: drawing the page's view
  in software took processor cores the kernel needed. So on the installed
  app, already on the card, these runs should be about the card's numbers;
  the fridge bracket's kernel-bound 694 s was not run again.

**It has to work on AMD, NVIDIA and Intel cards** (the user, 13 December):
see the rule "Every maker's card" and GP7, GP21 to GP24. Only NVIDIA can be
tried on this computer; an AMD card is in the Steam Deck; Intel is the
user's laptop (Iris Xe).

How sure each item is: **run** (seen on this machine), **read** (followed in
the code, not run), **to check**.
Priorities: **P1** first, **P2** soon, **P3** when the clock says it pays.

## What was found

- **run · The engine's browser gets no graphics card.** The service starts
  it with `--use-angle=swiftshader` (`server/src/browser.js` `browserArgs`).
  Headless Chrome on this machine, 13 December, both ways:

  | Started with | WebGPU adapter | WebGL drawn by |
  |---|---|---|
  | the app's switches | none | SwiftShader, on the CPU |
  | no SwiftShader switch | NVIDIA (RTX 5070 Ti) | the RTX 5070 Ti, Direct3D 11 |

- **read · The engine has a search on the card that never runs here.**
  `engine/src/core/deviation/gpuNearest.ts` finds each scan vertex's nearest
  face of the reference in a compute shader, for scans of 100 000 vertices
  and more (`meshWorker.ts`), and answers null with no adapter, so the CPU
  tree is searched. Its own timings: 655 000 vertices on 328 000 faces, 990 ms
  on the CPU and 71 ms on the card; 2.6 million on 1.3 million, 5.2 s and
  0.28 s; a scan standing well off the reference, 24 s and 0.11 s. The
  reading itself, distance and sign, is still worked out on the CPU in
  doubles: the two agreed to 3e-6 mm.
- **run · Every picture is drawn on the CPU.** The views the AI model looks
  at and the review's pictures come from that browser's WebGL.
- **run · The desktop app's engine window is on the card.** Corrected 14
  December: this said the engine runs in the Chrome or Edge found on the
  computer. That is the service run on its own. The installed app runs the
  engine page in an offscreen window of its own (`desktop/engine-window.cjs`),
  with the app's switches (`enable-unsafe-swiftshader`, and until GP24
  `ignore-gpu-blocklist`, `desktop/main.cjs`) and no forced software. A
  window made the same way, Electron 45.2.1 on this computer, offscreen and
  hidden, with and without `ignore-gpu-blocklist`: WebGPU on the NVIDIA
  adapter (Blackwell, not a fallback), WebGL on the RTX 5070 Ti. Not read
  in the app's own window; GP4's line now says it there.
- **read · Only the local AI model uses the card today** (llama.cpp over
  Vulkan, `localModels.js`). The service's own arithmetic is JavaScript in
  worker threads (`scanwork.js`, `cloudwork.js`, `cloud/work.js`); the
  engine's is workers, the OCCT kernel and Manifold in WebAssembly.
- **read · The engine's search asks for nothing one maker has alone.** It is
  WebGPU: it asks for the high-performance adapter and that adapter's own
  buffer limits, and cuts the work to fit them (`gpuNearest.ts`). Chromium
  runs it on each maker's own driver (Direct3D 12 on Windows, Vulkan on
  Linux, Metal on a Mac).
- **run · What is here to try it on.** This computer: one NVIDIA card (RTX
  5070 Ti) and a Ryzen 7 5700X3D, which has no graphics of its own. The Steam
  Deck: AMD, on Linux. The user's laptop: Windows, Intel Iris Xe built in and
  no second card (told 13 December). No AMD card on Windows, and no computer
  with two cards (GP21).
- **read · `hardware.js` leaves Intel cards out** when it picks the card for
  a local model (`usable`): right for models, wrong for the engine. What the
  engine draws with is asked of the browser itself (GP4), not read from there.
- **run · Where the clock goes, roughly.** The 12 longest job logs in
  `Documents/Scan2CAD/jobs` (November runs), the time between a log line and
  the next, summed: after "Deviation readings" 2120 s over 33 lines, after a
  picture 1619 s over 168, after "export" 1289 s over 38, after "review"
  497 s over 38. The AI model's thinking is inside those gaps, so they are
  upper bounds and not a profile. That is what GP1 is for.

## Rules for every item

- **The same answers.** The card searches (which face, which neighbour) in
  single precision; the reading is worked out on the CPU in doubles, as
  `gpuNearest.ts` does. An item is done when its readings agree with the CPU
  route to 1e-5 mm on the bench parts.
- **Every maker's card.** AMD, NVIDIA and Intel, on a card of its own or
  graphics built into the processor. So the work is WebGPU and WebGL, which
  all three run; a route only one maker has (CUDA) is never the only fast
  one. An item is done when it has run on a card of each maker and given the
  same answers there.
- **Never needed.** With no card, a refused driver or a lost device, the CPU
  route runs as today and the log says which ran. Clients' computers differ.
- **Clocked before and after** on the same parts (GP2), the numbers written
  into the item.
- **Engine work lands in Banana Scan** (AGPL, its own repository and tests),
  and the app's pin in `engine.json` moves after, benched.
- Tests light on the CPU: the touched files only, one at a time.

## Phase 0 · Measure

- [x] **GP1 · P1 · A clock for each stage, the model's time apart.** *Done
  13 December.* A run's result has `clock` (`server/src/runclock.js`):
  the seconds of each stage; the app's own calls to the engine, tool by
  tool; and with an AI model, within the modelling, the seconds its answers
  were waited for apart from the seconds its tool calls took. The report
  has it under "Time", the bench keeps it with each result and prints
  "Seconds by stage", and `--compare` sets two runs' side by side. A run
  picked up from its checkpoint goes on counting; a change to a finished
  part keeps the run's clock.

  **run · The first reading:** the plate by the built-in route (engine
  `d0b9333`, this computer, other work going on): 95 s, of them 86.6 s in
  274 calls to the engine. By stage: measuring against the scan 50.2 s,
  modelling 29 s, the review 6.6 s, repair 4.3 s, aligning 2.5 s. One call
  is 38.1 s of it: the deviation map (`reverse_body_compare_in_deviation`),
  the search GP3 puts on the card. Then `reverse_body_compare`, 12 s over
  30 calls.
- [x] **GP2 · P1 · The parts the clock is read on.** *Done 13 December,
  three parts of four.* The built-in route, so no model is paid for:

  ```
  node bench/run.mjs --port <port> --token <token> --settings '{"pipeline":{"useLlm":false}}' plate ../testdata/own-metroy-fridge-bracket ../testdata/clock/cap
  ```

  `testdata/clock/cap` and `testdata/clock/revo-tx22` hold a
  `reference.json` with no sizes beside the scan (`cap(0.30mm).ply`; the
  largest Revo mesh, `b33f7c38-tx22-3_/meshs/Mesh 1129_2.ply`).

  **run · As it is today** (engine `d0b9333`, app `e6c384d`, this
  computer with other work going on, one run each; kept in
  `testdata/bench-results/2026-12-13-19-32-gp2-before.json`). Seconds:

  | Part | Triangles | Whole run | open | inspect | repair | align | model | review | export | verify | In engine calls |
  |---|---|---|---|---|---|---|---|---|---|---|---|
  | plate | 135 000 | 99 | 0.4 | 0.8 | 3.3 | 2.4 | 31.6 | 6.1 | 0.5 | 51.4 | 89.3 |
  | fridge bracket | 289 000 | 694 | 1.0 | 1.9 | 2.1 | 26.1 | 615.4 | 10.6 | 2.0 | 33.0 | 668.3 |
  | cap | 1 365 000 | 247 | 3.8 | 7.1 | 60.7 | 17.3 | 105.3 | 18.0 | 0.5 | 31.7 | 217.7 |
  | Revo tx22 | 4 356 000 | over 2700, stopped | 12 | 24 | not left | | | | | | |

  The longest engine calls of each:

  - **plate:** the deviation map (`reverse_body_compare_in_deviation`)
    39 s in one call; `reverse_body_compare` 12 s over 30;
    `reverse_feature_add` 6.3 s over 28; the review 6.1 s; pictures 3.6 s.
  - **fridge bracket:** `reverse_feature_add` 202 s over 83 calls;
    `reverse_sketch_edit` 136 s over 114; `reverse_body_compare` 108 s
    over 26; `history_undo` 58 s over 67; `reverse_feature_remove` 32 s
    over 57. The deviation map 6.6 s, the review 10.6 s, pictures 4.3 s.
  - **cap:** `mesh_reduce` 29 s; `reverse_sketch_edit` 27 s over 55;
    `reverse_feature_add` 24 s over 51; the deviation map 21 s; the review
    18 s; `element_fit` 15 s over 10.
  - **Revo tx22:** never left the repair. Filling 270 holes under 8 mm took
    one call of 1112 s, then calls of 242, 223 and 698 s, each refused
    ("every rim crosses itself too much"), until the bench stopped it at
    45 minutes. Its repair ends since 23 December (GP25), so the part can be
    clocked now.

  A run stopped this way wrote no result, so no clock: since then a run that
  fails or is cancelled says in its log where its seconds went.

## Phase 1 · The engine's browser on the card

Small, in the app only, and it turns on what the engine already has.

- [x] **GP3 · P1 · The card first, SwiftShader where there is none.** *Done
  14 December.* `browserArgs` no longer forces `--use-angle=swiftshader`;
  `--enable-unsafe-swiftshader` stays. **run**, headless Chrome on this
  computer, the page served from 127.0.0.1 as the engine's is:

  | Started with | WebGPU | WebGL |
  |---|---|---|
  | the old switches | none | SwiftShader |
  | `--enable-unsafe-swiftshader` only | NVIDIA, Blackwell | RTX 5070 Ti, Direct3D 11 |
  | the same and the service's other switches | NVIDIA, Blackwell | RTX 5070 Ti |
  | `--disable-gpu` (as a computer with no card) | none | SwiftShader |

  **run**, the plate and the cap back to back, built-in route, engine
  `d0b9333` (`testdata/bench-results/2026-12-14-03-04-gp3-card.json` and
  `…-03-08-gp3-software.json`). Seconds:

  | Part | Drawn | Whole run | repair | model | review | verify | Deviation map | Pictures |
  |---|---|---|---|---|---|---|---|---|
  | plate | software | 101.5 | 3.8 | 33.6 | 6.5 | 52.7 | 40.6 | 3.7 |
  | plate | card | 49.9 | 1.8 | 14.6 | 3.8 | 26.9 | 20.7 | 0.3 |
  | cap | software | 247.2 | 62.7 | 106.1 | 17.6 | 31.5 | 20.8 | 2.5 |
  | cap | card | 123.4 | 35.6 | 44.0 | 9.7 | 18.1 | 11.4 | 0.3 |

  The same results both ways: the plate 8 of 8 sizes, 99.4 % within
  ±0.1 mm; the cap 2.4 %.
- [x] **GP4 · P1 · The engine says what it draws with, and mends itself.**
  *Done 14 December, but the lost context.* Once the page pairs, the engine
  reads its WebGPU adapter and WebGL renderer and logs one line, on either
  host: "Engine graphics: NVIDIA GeForce RTX 5070 Ti; WebGPU on nvidia
  blackwell, for the engine's searches", or "Engine graphics: software
  (SwiftShader); no WebGPU adapter, so the engine's searches run on the
  processor" (`browser.js` `graphicsWords`, kept in `engine.graphics`). The
  card's name is read for NVIDIA, Intel, AMD (Windows and the Steam Deck's
  Linux form) and Apple. A page that does not come up on the card is started
  once more drawing in software, where its host can (the service's own
  browser; the desktop app's window cannot, its drawing chosen as the app
  starts). *Lost graphics, done 14 December:* once the page pairs, the app
  puts a watch into it (`browser.js` `GRAPHICS_WATCH`) that counts each
  WebGL context lost and each WebGPU device lost, but not one the page lets
  go of itself (`WEBGL_lose_context`, `destroy()`). The engine reads the
  count every 20 s at most during a run and at every pairing, and logs each
  loss ("The engine page lost its graphics context (1 time since it
  started)"). Twice, and the next pairing (the next run, or the page found
  gone) starts the service's browser again in software. Not in the middle
  of a run: the page holds the part, and a new one holds nothing (AUDIT
  J11); the run goes on, Chromium giving the context back. The desktop
  app's window cannot move, so its log says to choose Software (GP5) once.
  A worker's WebGPU device is not seen: the engine's search there falls
  back to the processor by itself. The engine's side is tested with
  stand-ins (`enginegraphics.test.js`). **run**, the watch in headless
  Chrome on the RTX 2070 SUPER (14 December), a page with a WebGL canvas
  made before the watch went in: a context let go with
  `WEBGL_lose_context` counted 0; the graphics process crashed
  (`Browser.crashGpuProcess`) counted 1. The same drawing in software:
  SwiftShader runs in the graphics process too, so its crash is a loss
  there as well, and a page already in software that loses twice is only
  told of (the log line), not moved.
- [x] **GP5 · P2 · A setting.** *Done 14 December.* Settings › Engine ›
  Engine graphics (`engine.graphics`): **Auto** (the default: the card,
  software where the page does not come up on it or lost its graphics
  twice), **Graphics card** (the app never moves it to software: a page
  that does not come up fails, as before) and **Software**.
  `SCANLOCAL_ENGINE_GRAPHICS=software` outweighs it. The service's own
  browser is started again when the setting changes, at its next page. The
  desktop app reads it as it starts and, for Software, turns off the card
  for the whole app (`app.disableHardwareAcceleration()`: Chromium draws
  every window in one process), so there a change is taken at the next
  start; the setting says so. GP4's line and the count of lost graphics
  are under the setting, in `/api/state`'s `engine.graphics`, and in the
  diagnostics bundle (`versions.json` `engine.graphics`). Graphics card
  does not force a driver Chromium refuses (GP24).
- [ ] **GP6 · P1 · The same results both ways, on each maker's card.** *Done
  on NVIDIA, 23 December; the other makers with GP7.* The
  bench parts run on Software and on the card: deviation readings within
  1e-5 mm, the same sizes, fit and angle check. Pictures differ at edges
  only. Each maker's driver compiles the shader its own way, so a near tie
  between two faces may fall the other way from one card to the next: the
  reading in doubles is what has to agree. Tests that compare pictures stay
  on Software; `openpage.test.js` follows the new arguments. **So far
  (14 December):** the plate and the cap give the same sizes and the same
  share within tolerance both ways (GP3). No test compares pictures:
  `engine.test.js`, the one that starts a real browser, passes on the card.

  **run · The readings compared** (23 December, the RTX 5070 Ti, engine
  `f0d6735`): not the same. On the fridge bracket 135 of the scan's 144 293
  readings were off on the card, by up to 0.0097 mm, on the same part and
  alignment; the true distance, worked out against every face, was the
  processor's. Five readings on the reference (four on the plate, one on the
  cap) had a value one way and none the other. The cause: the shader took a
  face's plane from its corners in single precision, and on a long thin face
  that plane leans, by hundredths of a millimetre from a far corner. A bent
  sheet's flats and rounds are such faces. On a made-up bar of 1 440 of them
  22 % of the readings were off, by up to 0.028 mm. The map's words, "the
  readings agreed to 3e-6 mm throughout", were from spheres of even faces.

  Mended in Banana Scan `5ab8a13` (branch `fix/card-thin-faces`, from the
  pin; merges cleanly into its `dev`): the faces' normals go to the card
  worked out in doubles, and a point beside a face is measured to its edges.
  No slower. The same bench with it:

  | Part | Readings, scan and reference | Worst difference | With a value one way only |
  |---|---|---|---|
  | plate | 68 288 + 270 478 | 3e-9 mm | 0 |
  | cap | 54 875 + 851 938 | 5e-7 mm | 0 |
  | fridge bracket | 144 293 + 276 701 | 1.3e-6 mm | 0 |

  The sizes, the alignment, the angle check, the feature tree and the STL
  are the same both ways, byte for byte. The alignment's search (GP11) is the
  same shader, so it is mended with it. One thing that is not the card's:
  drawn in software the cone and sphere fits run out of their 30 s
  (`regions.js` `ASK_MS`) sooner, so a slow computer may ask for fewer.
- [ ] **GP7 · P1 · AMD, NVIDIA and Intel, each run.** GP4's line, GP6's
  check and GP9's clock on each row. **To check**, all but the first:

  | Card | System | Where |
  |---|---|---|
  | NVIDIA, a card of its own | Windows | this computer |
  | NVIDIA, an older one (RTX 2070 SUPER, Turing) | Windows | the user's second desktop: GP4's line run (headless Chrome: "NVIDIA GeForce RTX 2070 SUPER; WebGPU on nvidia turing"); no test scans there for GP6 or GP9 |
  | AMD, built in | Linux | the Steam Deck |
  | AMD, a card of its own | Windows | to find |
  | Intel, built in (Iris Xe) | Windows | the user's laptop |
  | Intel Arc | Windows | to find, if one can be |
  | two cards (GP21) | Windows | to find |
  | any | Edge in place of Chrome | this computer: *run 24 December*, below |
  | none | a virtual machine | falls back (GP4); no virtual machine on this computer to try it in |

  **run · Edge** (24 December, Edge 159 against Chrome 159, engine 0.15.11,
  the bench plate, built-in route; other work was going on, 12 to 40 % of the
  processor). GP4's line is the same in both: "NVIDIA GeForce RTX 5070 Ti;
  WebGPU on nvidia blackwell", and "software (SwiftShader); no WebGPU adapter"
  with the setting on Software. GP6: both deviation maps of Edge are Chrome's
  to the byte. Edge on Software against the card: no reading more than
  0.000 000 5 mm off, two of the reference's 270 414 with a value one way and none
  the other; the sizes the same all three ways. GP9: Chrome 43 s, Edge 46,
  Edge on Software 99 (the map 31 s for 1.5, the pictures 15).

  A Mac when the Mac build is taken up again. Linux first of the unknowns:
  headless WebGPU there may need a switch of its own.
- [ ] **GP21 · P1 · The strong card on a computer with two.** A laptop with
  Intel or AMD graphics built in and an NVIDIA or AMD card beside it: the
  engine asks for the high-performance adapter, and **to check** is that a
  headless browser gives it (Chromium has a switch to force it). GP4's line
  names the card in use, and GP5's setting can name the other.
- [ ] **GP22 · P1 · Small cards.** Built-in graphics share the computer's
  memory and allow smaller buffers. The search already cuts its work to the
  adapter's limits; **to check** on Intel built-in graphics with the largest
  Revo scan: it runs, or it falls back to the CPU and says so. It never
  fails the run.
- [ ] **GP23 · P2 · Where a card is slower than the processor.** Built-in
  graphics may lose to the CPU's helpers on some work. Each item is clocked
  on a built-in card as well as a strong one (GP2's parts); where the card
  loses, the CPU route is kept for that kind of adapter, and the floor of
  100 000 vertices is set from those numbers.
- [x] **GP24 · P2 · A driver the browser refuses.** Chromium refuses some old
  Intel and AMD drivers: then there is no adapter and the CPU runs, as
  today. GP4's line says so in words a person can act on ("the graphics
  driver is too old for the browser: update it"). The engine's browser is
  not told to ignore the refusal by default: a refused driver can draw
  wrongly. **Decided 14 December (the user): never forced.** The desktop
  app passed `ignore-gpu-blocklist` to every window since 17 November, for
  WebGL on odd drivers; it is dropped, so a refused driver is left refused
  in the app as in the service's own browser, and the page draws in
  SwiftShader and says so (GP4). GP5's "Graphics card" does not force it
  either. *The words, done 14 December:* Chromium's reason ("Problems
  detected" in `chrome://gpu`) cannot be read from outside, and once it
  draws in software it no longer lists the card (`SystemInfo.getInfo`,
  run on the RTX 2070 SUPER: only SwiftShader). Its feature status can be
  read (over the pipe, or Electron's `app.getGPUFeatureStatus()`): WebGL
  `unavailable_software` with no one having chosen software, while the
  system lists a card (`hardware.js`, now with the driver version on
  Windows for every maker), is the browser refusing it. GP4's line then
  ends: "The browser would not draw on Intel(R) Iris(R) Xe Graphics
  (driver …): it refuses some graphics drivers, mostly older ones, and
  updating the driver may let it" (`browser.js` `graphicsRefusal`). WebGL
  on the card with WebGPU turned off for it is said too, but not on
  Linux, where headless WebGPU is off whatever the driver. Kept in
  `engine.graphics.refused`. **run**, the RTX 2070 SUPER, Chrome made to
  draw in software with `--disable-gpu` (the same feature status as a
  refusal): the line names the card and its driver, 621.47 as
  `nvidia-smi` says it; on the card it says nothing more. **To check**
  with a driver Chromium really refuses (GP7): none is here.
- [x] **GP8 · P2 · The card shared with a local model.** *Done 14 December,
  on an 8 GB card.* A local model's
  context is planned from the card's free memory (`localModels.js`). The
  engine's buffers are small beside it (tens of megabytes for millions of
  vertices), but **to check** on a card with a model loaded: the search
  still runs, and when it cannot it falls back and says so. The smallest
  card to hold to is 8 GB (the user, 14 December).

  **run, so far** (14 December, the RTX 2070 SUPER, 8 GB, Windows, headless
  Chrome; a bench page, not committed, running `gpuNearest.ts` on an
  icosphere reference of 1.3 million faces and a noisy sphere scan of 2.6
  million vertices, a WebGL view drawing 4 million points beside it):

  | Case | Search ran on | Search | Map | Card used |
  |---|---|---|---|---|
  | alone | the card | 0.33 s | 0.31 s; the processor's 6.8 s, within 3e-7 mm | +0.2 GB for the page |
  | the page holding 16 GB more | the card | 0.31 s | 0.35 s | 7.5 of 8 GB |
  | drawn in software | the processor, "no WebGPU adapter" | | 6.7 s | |

  On Windows the card's memory does not run out for the page: 16 GB of
  buffers on an 8 GB card were all given, the driver paging what is not in
  use to the computer's memory. So beside a model the search does not
  fail and fall back: what can suffer is the speed of whichever is paged
  out. The app's plan for this card (`planWays`): 7.2 GB usable of 8;
  Gemma 4 E4B the one model in the catalogue all on the card, 7.13 GB at a
  16k context; Qwen3 8B partly on the processor.

  **run, with the model** (the same day and bench): Gemma 4 E4B loaded
  first by the app's own `prepareLocalModel`, which read 2.4 GB already
  held by other programs and planned a 16k context partly on the
  processor (3.4 GB on the card, 2.0 GB left free); then the page. The
  model's speed answering a 400-token question, tokens a second:

  | Case | No view drawn | A view of 4 million points drawn every frame |
  |---|---|---|
  | the model alone | 25 | 25 to 27 |
  | while the search ran 22 times | 27.2 (searches 0.11 to 0.13 s) | 26.8 (0.14 to 0.15 s) |
  | after, the page left open | 26.8 | 6 |
  | the page holding 8 GB more | 12.2 | 5.7 |

  The search beside the model ran on the card every time, its first in
  0.36 to 0.39 s and its map within 3e-7 mm of the processor's, and took
  nothing from the model; the page and the search took 0.2 GB. What slows
  a model is a view drawn without pause, and the card overfilled. The
  engine's view does not draw without pause: its frame loop sleeps after
  half a second with nothing to draw (`src/viewer/frameLoop.ts`), so its
  pictures cost the model a moment each, not a share of its speed (the
  view drawn every frame is my bench's, not the engine's). Overfilled,
  Windows pages instead of refusing, the search keeps the card and the
  model halves (12.2): a run started now plans against the memory free
  then, and a program that takes more later is not the app's to stop.
  Nothing to change in the app. **To check** on Linux and macOS, where the
  card may refuse instead of paging: there the search falls back and,
  with the engine's `458c842`, says so (`mapSearchWords`).

  *Which search ran, said, 14 December:* the search answered null for
  every reason it could not run, and the map fell back without a word.
  Banana Scan's `nearestFacesOnCard` now gives the adapter or why not, the
  worker sends it with the map, and deviation answers carry it
  (`deviation.search`). The app logs it once a map (`engine.js`
  `mapSearchWords`): "Deviation map: nearest faces searched on the
  graphics card (nvidia turing), the map in 0.64 s", or "on the processor,
  as the browser offered no WebGPU adapter, …". The engine's change is
  Banana Scan `458c842` on its `dev`, and the app is pinned to it (14
  December, without GP9's bench: it adds words to the map's answer and
  moves no search). Through the app on this card, a map of a 160,000-vertex
  scan logged "…on the graphics card (nvidia turing), the map in 0.48 s",
  one of 10,000 "…on the processor, as the scan has fewer than 100,000
  vertices".
- [x] **GP9 · P1 · Clocked, and written down.** *Done 23 December.* GP2's parts again; the
  README's "GPU switches" paragraph and the changelog say what changed.
  *Mostly done 14 December:* the plate and the cap clocked both ways
  (GP3); the README, the API reference and the changelog written.

  **run**, all three parts one after the other, nothing else going on
  (23 December, the RTX 5070 Ti, engine `f0d6735` with GP6's mend, built-in
  route; `testdata/bench-results/2026-12-23-21-45-gp9-card.json` and
  `…-21-50-gp9-software.json`). Seconds:

  | Part | Drawn | Whole run | repair | align | model | review | verify | Deviation map | Pictures |
  |---|---|---|---|---|---|---|---|---|---|
  | plate | software | 130 | 4.1 | 2.4 | 44.9 | 6.9 | 66.5 | 50.6 | 4.0 |
  | plate | card | 62 | 2.2 | 1.4 | 18.1 | 5.0 | 32.6 | 26.1 | 0.3 |
  | cap | software | 312 | 86.9 | 19.0 | 129.5 | 21.7 | 35.2 | 23.3 | 2.5 |
  | cap | card | 145 | 41.8 | 11.6 | 54.0 | 12.0 | 18.2 | 9.9 | 0.4 |
  | fridge bracket | software | 416 | 2.6 | 61.9 | 296.2 | 12.5 | 36.0 | 6.2 | 4.3 |
  | fridge bracket | card | 126 | 1.4 | 33.3 | 64.4 | 4.6 | 17.9 | 1.7 | 0.3 |

  The bracket, kernel work above all, gains the most: its sketch edits 77.5 s
  to 12.7, its feature adds 76.1 to 19.8. That fits the reading at the top of
  this plan, that drawing in software takes the cores the kernel needs. Both
  ways are 17 to 28 % slower than on 14 December (the plate and the cap, an
  older engine and app); why was not looked into.

## Phase 2 · More of the engine on the card

In Banana Scan, each by the shader's tree walk that `gpuNearest.ts` has.
Only where GP1 shows the time.

- [x] **GP10 · P2 · Both ways of the deviation.** What is inside the
  deviation map's one call is not known yet: it meshes the bodies to a
  0.01 mm chord, then reads the scan against them and them against the scan.
  The plate's scan has 68 000 vertices, under the search's floor, and its
  call is the longest of the three (39 s), so the search on the scan's side
  is not what it waits for there. **To check** first, with GP3 on: which
  part of the call the card shortens. The part-side readings
  (`deviation-reference.ply`, which the angle check, the fin check and the
  review read) go through the same search: **to check** that they pass the
  100 000-vertex floor and take the card's route, and what the floor should
  be once a device is already set up.

  *The part-side readings, done 14 December:* they did not take the card at
  all. The map on the reference (`deviate-reference`) read every reading
  against the scan by the CPU tree, on one thread, whatever its size.
  Banana Scan `8765744`, pinned the same day (without GP9's bench), sends a
  reference cut into 100 000 readings or more to the same search on the
  card, the other way round: the scan is the surface searched. Each
  reading's reach, facing and squareness stay on the CPU in doubles. The
  card keeps the two surfaces, so the two maps do not re-upload each
  other's. The map says which ran, and the app logs it: "Deviation map on
  the reference: nearest scan faces searched on the graphics card (nvidia
  turing), the map in 0.87 s".

  Run on the RTX 2070 SUPER (a noisy sphere scan, a sphere reference cut
  as the engine cuts it; the same bench as GP8):

  | Readings | Scan vertices | Card, search + readings | Processor | Worst difference |
  |---|---|---|---|---|
  | 4 500 | 655 000 | 0.16 s, the device set up first | 0.03 s | 4e-7 mm |
  | 16 700 | 655 000 | 0.05 s | 0.07 s | 1e-6 mm |
  | 57 600 | 655 000 | 0.05 to 0.08 s | 0.18 s | 8e-7 mm |
  | 187 600 | 655 000 | 0.12 to 0.24 s | 0.55 s | 8e-7 mm |
  | 1 126 000 | 2 621 000 | 0.37 to 0.54 s | 2.8 s | 7e-6 mm |
  | 1 126 000, the scan 1.5 mm off | 2 621 000 | 0.49 s | 9.0 s | 5e-6 mm |

  Every reading the same with and without a value, both ways, and no face
  the card could not give. The floor stays at 100 000: below it the card
  wins tens of milliseconds once set up, and loses them setting up.

  **run · The plate's long call** (GP9's bench): 26.1 s on the card, of which
  the map on the reference is 25.2 s, though its 270 478 nearest faces are
  found on the card, which takes well under a second. The scan's side is
  0.28 s. So what is left is on the processor: **read**, not profiled, the
  second search, for the nearest face that faces the reading's way
  (`closestFacing`), made for each reading whose nearest face does not, one
  after another on one thread; where no such face is in reach it opens every
  face within it. The cap's is 6.8 of 9.9 s, the bracket's 0.7. In software
  the same map takes 48.5 s, the page's drawing beside it.

  *The facing search, 23 December, in Banana Scan `564e431` (pinned the
  same day):* **run**, the reading above
  holds. Profiled outside the app, 14.4 of the plate map's 15.5 s were
  `closestFacing`, 80 378 searches of which 45 350 found nothing and so
  opened every scan face in reach. The card now makes that search, the facing
  test in its walk of the tree. Its first form gave one face a reading, and
  one to four readings a map came out blank on one side only: two faces
  nearer to alike than single precision tells, one of which passes the
  squareness test and the other not. So the card gives every face it cannot
  tell from the nearest, up to eight, and the processor picks in doubles. A
  face on the facing limit itself, or more than eight, is left to the
  processor (none on the plate, 25 of 8 699 on the bracket). Against the
  processor's, at facing limits of 30°, 60° and 90° on the plate and the
  bracket: every reading the same to the bit, no blank that differs, the
  plate's 14.8 s in 0.33 s.

  Through the app (GP9's bench, the RTX 5070 Ti), the map on the reference:

  | Part | Readings | Before | After |
  |---|---|---|---|
  | plate | 270 478 | 25.2 s | 1.24 s |
  | cap | 851 938 | 6.80 s | 0.78 s |
  | fridge bracket | 276 701 | 0.66 s | 0.37 s |

  Against the software run every reading is within 1.3e-6 mm, no blank
  differs, and the results and STL files are the same. The plate's whole run
  took 40 s for 62, the cap's 142 for 145. The bracket's says nothing: other
  work held the computer at 37 to 41 %, and back to back it took 164 s on the
  engine before and 135 s on the one after, the difference in kernel calls
  this does not touch. If the second search cannot run on the card the
  processor makes it and the log says why. AMD and Intel are GP7's.
- [x] **GP11 · P2 · The alignment's closest-point passes.** Each ICP pass
  pairs every sample with the reference, the bulk of the pass, on helper
  workers today (`icpPool.ts`), and not at all past 1.5 million reference
  triangles. On the card: the pairing; the median and the 6×6 solve stay on
  the CPU in doubles. *Done 14 December, in Banana Scan `378a417`, pinned
  the same day (without GP9's bench).*

  Clocked first, on the bench page (a 2.6 million vertex scan of a lumpy
  egg, turned and moved off its reference; the RTX 2070 SUPER): nearly all
  of an automatic fit is its screening, every start pose given a few passes
  of 4 000 samples, many from far off the part. That was 20.9 of 21.5 s on a
  1.3 million face reference and 43.9 of 44.9 s on 5.2 million; the coarse
  and fine passes took under a second. The helpers never started: they
  need a cross-origin isolated page, and the engine's is not, in the app or
  in Chrome.

  The passes now find each sample's nearest face with the deviation map's
  search on the card, and the pair is read off that face on the CPU, as
  before (`icpCard.ts`). The reach, the facing test and the facing search
  are unchanged. With no card, or one that fails, a pass goes to the
  helpers or is paired on the CPU. The automatic fit and the fit from
  picked pairs use it; the fine fit on a marked surface starts close and
  does not.

  | Reference faces | Fit on the card | On the processor | Through the app, before → after |
  |---|---|---|---|
  | 330 000 | 1.5 s | 11.1 s | 12.5 → 2.7 s |
  | 1 310 000 | 2.2 s | 22.9 s | 22.3 → 3.2 s |
  | 5 240 000 | 4.2 s | 44.0 s | 43.7 → 4.7 s |

  The fits agree within 8e-6 mm at 50 mm from the centre; a fit given each
  sample's own nearest face is identical to the tree's (the engine's
  `icpCard.test.ts`). Drawn in software, the fit runs on the processor as
  before (28.5 s) and says why. The app logs it once a fit: "Alignment:
  nearest faces for its samples searched on the graphics card (nvidia
  turing), the fit in 2.47 s". **To check** on the test scans (GP9's
  bench).
- [ ] **GP12 · P2 · Wall thickness.** Rays from every vertex through the
  scan's tree (`thickness/parallel.ts`): 720 000 triangles, a 6-ray cone,
  11.2 s on one core and 1.8 s on 16 helpers. A ray walk in the shader.

  *Clocked 14 December, not started:* the app's runs never call it. The
  thickness map is the engine's `thickness_measure` tool, which only the
  model may call; `scan_qa`'s thickness, which the pipeline reads, is read
  on a grid, not by these rays. So it is not on GP1's clock, and phase 2
  is only where the clock shows the time. Through the app on the RTX 2070
  SUPER, 16 threads, a 2.6 million vertex scan (a closed egg):

  | Thickness map | Time |
  |---|---|
  | the scan's tree built, the first map only | 7.5 s |
  | one ray along the normal, the default (one thread: helpers start at 4 rays a point) | 4.5 s |
  | a 6-ray cone (14 helpers) | 6.7 s |
  | the sphere (helpers) | 2.5 s |

  On the card the rays would take well under a second, but the first map
  would still wait on the tree (12 s down to some 8 s), which the card
  does not build. Worth more first, on the CPU: the thickness tree is a
  second tree of the same scan beside the one the deviation searches
  (`scanSurfaceOf`); one tree for both would save the 7.5 s wherever a
  deviation came first. *That one tree is built* (Banana Scan's pull request
  95, 24 December; in the app since its pin moved, the same day). The card's half is not
  planned.
- [ ] **GP13 · P3 · What else the clock names.** Segmentation, curvature,
  the mesh wrap and Mesh Doctor are per-vertex work that may suit; none is
  planned until GP1 shows it costs.

## Phase 3 · The service's own cloud work

The cleanup and the cloud stages (`server/src/cloud`, `pointcloud.js`,
`closecloud.js`) are neighbour arithmetic over millions of points, which
suits a card, but Node has no WebGPU of its own. The largest piece here.

- [x] **GP14 · P3 · Which way: decide first.** *Way 1 since 23 December: a
  hidden page of the browser the app has, the CPU route kept for every
  computer without a card. On 14 December this was decided for way 3, WebGPU
  in Node by Dawn's bindings, which does not load in the desktop app (below).*
  Three, **to check**:
  1. In the engine's page, by WebGPU: there after phase 1 on every maker's
     card; costs sending the points over (20 million points, 240 MB).
  2. A native helper by CUDA, as the capture branch has
     (`native/capture-helper`): fastest, NVIDIA only, so Linux with AMD and
     Macs keep the CPU.
  3. WebGPU for Node (Dawn's bindings): one code for every card, if it is fit
     to ship in the installer.

  By the rule "Every maker's card", way 2 alone is out: it is way 1 or
  way 3, and CUDA at most beside one of them.

  **run · Both tried on one search** (14 December, the RTX 2070 SUPER): the
  k nearest of every point (k 8, rings out to 4), the search under the
  stray-point filter, mirroring `Grid.knn` exactly (the same hashed cells,
  rings, stop rule and order in a cell). The card says which neighbours;
  their mean distance is worked out after, in doubles. One WGSL kernel run
  both ways, on a scanned surface made up (a lumpy egg 120 × 80 × 60 mm,
  scattered 0.02 mm, strays off it): `scripts/gpu-cloud-bench/`.

  | Points | The service's CPU, one thread | Way 1, the engine's browser | Way 3, WebGPU in Node |
  |---|---|---|---|
  | 1 million | 6.0 s | 1.7 s | |
  | 2 million | 14.8 s | 2.1 s | 3.3 s, its first start (Dawn's files read) |
  | 8 million | 68.8 s | 3.9 s | 1.6 s |

  Every point had the same k neighbours all three ways (the means within
  3e-10 mm). The search itself is the same on the card either way (0.15 s
  for 2 million, 0.53 s for 8). What differs is around it:
  - **Way 1** sends the points over: 473 MB for 8 million (the points by
    cell, their table) fetched by the page from the service, and the
    answer posted back, 1.6 s of its 3.9; and the browser up and a device
    set up first, 1.1 s. It needs nothing new and the page is proven on
    the card (GP3), but it shares the engine's browser and waits on it.
  - **Way 3** hands the arrays straight to the card: no sending, no
    browser. Dawn's `webgpu` 0.6.2 (the Dawn team's own package, MIT;
    Dawn BSD-3) loads in a worker thread, as the cloud work runs
    (`cloud/work.js`), again after the worker ends, in 0.2 to 0.3 s. Its
    module is N-API, so the same file loads in Node and in the desktop
    app's Electron, where the service runs in the main process. It runs
    each maker's driver the way Chrome does (Direct3D 12, Vulkan, Metal).
    With no real card it offers no adapter (asked for a fallback, it gave
    none), so the CPU route runs, as the rule "Never needed" wants.

  So way 3: faster where the clouds are large, and free of the browser.
  The cost is in the installer: 33 MB on Windows x64 (`dawn.node`,
  `dxcompiler.dll`, `d3dcompiler_47.dll`), 21 MB on Linux x64 and on a
  Mac. **To check** before it ships: `d3dcompiler_47.dll`'s terms
  (Microsoft's, from the Windows SDK; Windows 10 and later carry it
  already), NOTICE.md for Dawn, Tint and DXC; Linux needs a Vulkan loader
  (`libvulkan.so.1`), so the Steam Deck first (GP7); a 0.x package, so it
  is pinned and its version bumped on purpose. CUDA beside it: not
  wanted, since the same kernel runs on NVIDIA through Dawn.

  **run · Way 3 does not run in the installed app** (23 December, this
  computer, `webgpu` 0.6.2). The table above was made in plain Node; that
  the file loads in Electron as well was said there without a try, and it is
  wrong. On Windows `dawn.node` is linked to `node.exe` by name (72
  functions, not loaded on demand), and Electron 45.4.1 crashed at the
  `require`, in the main process and in a worker. The desktop app runs the
  service inside Electron, so there it would take the app down. In plain
  Node the same package did everything asked of it.

  So way 1, and not in the engine's page: a page of the service's own, so
  the engine and a cleanup never wait on one another. Nothing new is
  shipped, the 33 MB are saved, and a graphics driver that crashes takes a
  browser's graphics process with it, not the app. What it costs is what the
  table shows: the page up and the points sent over, a second or two a task.
- [x] **GP15 · P3 · Neighbours.** The grid and its searches (`cloud/grid.js`):
  normals and the plane fitted round each point, the stray-point filter, the
  doubled layers, the smoothing (`cloud/filters.js`), and the rims of the
  marker dots' holes (`cloud/dots.js`). *Done 23 December, on NVIDIA; the
  other makers with GP7.*

  All of them ask each point for its k nearest and now go through one
  function, `eachKnn` (`cloud/card.js`). For 100 000 points and more it asks
  the card, by a page of the service's own (`cardpage.js`, a kernel in
  WebGPU): in the desktop app a window never shown (`desktop/card-window.cjs`),
  otherwise a second headless browser. The page is opened at the first search
  that wants it and closed after a minute without one. A cleanup's log says
  which ran: "Neighbours searched on the graphics card (3 searches, 7,397,014
  points, 14.3 s)", or on the processor and why.

  **The same to the last bit**, not to a tolerance. The card gives four
  neighbours more than asked, in single precision; the processor works their
  distances out in doubles, puts them in `Grid.knn`'s own order, ties
  included, and searches a point again itself where the k-th is too close to
  the last the card gave (one part in 100 000). 24 points of every half
  million are searched both ways: a card that answers wrongly is not used
  further in that task. A search the page refuses, breaks off or does not
  answer in time goes on on the processor from where it was. After two such
  failures one after another, or with no adapter, the card is left alone
  until the app is started again.

  **run** (the RTX 5070 Ti, nothing else going on; a Revo cloud of 2.55
  million points, the standard cleanup and a smoothing, each task as the app
  runs it, in Node). Seconds:

  | | Before | Now, processor | Now, card |
  |---|---|---|---|
  | the check | 43.1 | 36.6 | 30.0 |
  | stray points | 30.6 | 26.9 | 4.9 |
  | smoothing | 88.9 | 63.4 | 14.8 |
  | all the steps | 127.3 | 97.9 | 27.3 |

  In the desktop app's Electron (45.4.1), the window hidden: the check
  30.2 s, all the steps 36.0 s, the app's main process never held up for
  more than 30 ms. The cleaned cloud and the check's findings came out
  identical every way. So did every neighbour and distance on clouds made to
  be hard: flat sheets on an even grid, where nearly every distance is
  another's too, and 20 000 points in one clump. "Now, processor" is faster
  than before only because the smoothing and the plane fits go cell by cell
  too (CLEANUP.md K51). What is left of the check is mostly not neighbours:
  the marker dots' own search (`markers.js`) and the pieces, on one thread.

  **To check** with GP7: headless WebGPU on Linux may want a switch, and on
  built-in graphics whether 100 000 points is the right floor (GP23).
- [x] **GP16 · P3 · Scans placed on one another.** The description of each
  point (FPFH), the scoring of the rough fits (RANSAC) and the fine fit's
  pairing (`cloud/register.js`).

  **Settled (23 December): not on the card.** Clocked on Revo's five merges,
  the fine fit was 41 % and the check that no scan passes through another
  24 %; the description 5 % and the rough fits 7 %. The first two are
  hundreds of searches of 1,000 to 3,000 points, each waiting on the one
  before. GP15 pays from 100,000 points a search: here the asking would cost
  more than the search.

  **What was slow was the search itself**: it read every cell within reach,
  though the nearest point was in the first or second. `Grid.closest` goes
  ring by ring, stops where nothing nearer can lie, starts past the empty
  cells, and of points equally far takes the one the old search took. The
  fine fit no longer makes a list for each point.

  **run** (seconds of processor time, the machine being shared; the whole of
  `alignAuto`, two starting seeds):

  | | Before | After |
  |---|---|---|
  | Seed 1 | 97.4 | 55.0 |
  | Seed 2 | 76.1 | 44.5 |

  Every pose, figure and log line is the same on all five sets at both.
- [x] **GP17 · P3 · The closed skin.** The winding number at every cell of
  the grid, summed over the points (`closecloud.js`).

  **Done (23 December).** Clocked first, stage by stage, and the card was not
  the first thing to do. The winding number was 40 to 50 % of the closing,
  but read up to eight times at one place (a brick's nodes are its
  neighbours' too); each point's distance to its neighbours was worked out
  again though the step before had it; the skin was drawn through a lookup a
  node. Each is now done once (`nearest`, `windingTree`, `sparseNets`,
  `scannedOf`, `manifoldMesh`), on every computer.

  **Then the card**, for what is left of it on large clouds: 400,000 brick
  corners and more (`cloud/cardwind.js`, a second kernel in
  `cloud/cardpage.js`, by GP15's page and its fallbacks). It walks the
  processor's own tree. Places are counted in whole steps of the grid and
  points kept from the grid's node nearest them, so that single precision is
  as good 200 mm out as at the corner. With each reading it works out how far
  off it can be; past 1e-4, or where a cluster lies just at the limit of
  being far, it leaves the place to the processor (0.2 % of them). The skin
  asks only which side of a half a reading or a blend of eight is on: one
  within 2e-4 of it is read again on the processor. So the mesh is the same to
  the last bit.

  **run** (the RTX 5070 Ti; Revo clouds; seconds of processor time, the
  machine being shared, each against the code before):

  | Cloud | Points | Before | Processor | Card |
  |---|---|---|---|---|
  | 8651cd4d, Quick | 315,267 | 27.5 | 6.2 | not asked |
  | Merge_05, Quick | 374,022 | 31.8 | 4.9 | not asked |
  | 12a751e2, Fine | 485,536 | 40.4 | 8.2 | not asked |
  | fc8168ec, Fine | 892,930 | 60.2 | 9.8 | – |
  | 59c08636 (570 mm), Fine | 2,012,614 | 130.5 | 25.8 to 37.4 | 27.4 |
  | b33f7c38 (280 mm), Fine | 2,880,632 | 187.3 to 222 | 37.3 to 40.6 | 31.3 |

  Where two figures stand, the lower is from a quieter hour. The card saved
  9 to 10 s of the two largest, run one after the other with the processor
  (37.4 and 40.6 there); its own part took 1.6 and 3.0 s, the page's opening
  included. 26 million places read both ways on the cap: at most 2.3e-6
  apart.

  Every mesh is the one the code before made, compared by hash, but for the
  two largest, where that code was wrong: it numbered an edge u × 2^32 + v,
  which past 2.1 million vertices no double holds, and took edges for one
  another (157,031 split for 8,587, 45 vertices no numbers, nothing left
  open; in 0.12.0). With that number alone mended, the code before gives the
  same two meshes.

  **To check** with GP7 and GP23: on built-in graphics, whether 400,000 is
  the right floor.
- [x] **GP18 · P3 · The cloud's pictures** (`cloud/pictures.js`). Splats into
  a depth buffer; small beside the rest. Likely left as it is.

  **Settled (23 December): left on the processor.** They are drawn only for
  the AI model's look at a cleanup, from 400,000 points at most: the sheet of
  six views 0.22 to 0.27 s of processor time, a close-up 0.10 to 0.12 s (**run**,
  8651cd4d and b33f7c38). The card's page takes longer to open. Each
  close-up drew the whole sheet again and threw it away; it no longer does:
  the sheet and three close-ups in 0.55 s for 1.34, the same pictures to the
  last bit.

  What took time in that look was finding the pieces (`components` in
  `cloud/clusters.js`), which ten other places in a cleanup use too: a look
  into a table for each of a cell's 62 neighbours. The cells are now sorted
  and walked row beside row, on the processor. **run** (processor time, the
  machine being shared): 7.9 s became 0.7 on the 2.9 million points of
  b33f7c38 and 5.6 became 0.6 on 59c08636; the pieces found and told what
  they are, 10.0 s to 2.1 and 9.0 to 2.0. The same labels on eight scans, six
  of them at four settings of the gap.

## Phase 4 · The window's own views

Added 23 December by a review of every open plan. The three phases above
are the engine's browser and the service; these are the page a person
looks at, where the card already draws (WebGL, every maker's). GP27 is
built, and not yet seen on the two computers it is for.

- [ ] **GP26 · P2 · Selecting on the card.** *Not needed so far:* W42 was
  built on 23 December and selects on 4.36 million triangles with the brush at
  144 pictures a second on this computer. Left is a look on the Iris Xe laptop
  and the Steam Deck; only under 30 there is any of this to be built. As
  first written: on the cleanup page a shape
  drawn on a mesh finds its triangles on the page's own thread, and the
  brush's ray tries every triangle (`clean/workspace.js`); the largest mesh
  tried was 85,732 triangles, and Revo Scan's own run to 4.4 million.
  `STUDIO.md` W42 moves the search to a worker with a tree first. If that
  does not hold 30 frames a second under the brush, the card's way: each
  triangle drawn once in its own number to a picture off the screen, and
  the shape read from that picture. It is WebGL 2, which all three makers
  run, and "seen only" comes with it; "through" stays the worker's.
  *Done when:* W42's figures, on a card of each maker (GP7's computers).
- [ ] **GP27 · P3 · A large mesh drawn in levels.** The cleanup page loads
  and draws the whole mesh: two million triangles turned at 30 to 37 frames
  a second on the computer it was measured on
  (`docs/cleanup-measurements.md`, which does not name the card). Not read
  on built-in graphics. The points are already drawn as a sample that fills in
  on zooming; the scan looked at before a run is thinned past 400,000
  triangles. The same for a mesh on the cleanup page and in Studio past a
  count the card's own speed sets, the whole mesh still what every tool
  works on. *Done when:* the 4.4 million triangle mesh turns at 30 frames a
  second on the Iris Xe laptop and the Steam Deck.

  **Built (25 December) for the cleanup page; not run on those two, so not
  ticked.** (`mesh/meshlevels.js` makes the levels in the mesh's worker,
  `mesh/leveldraw.js` draws them.) No count of triangles and no card's name
  decides: the page times its pictures, and where they take longer than 34 ms
  the mesh is made in coarser levels (six of this one), each about half the one
  before, on corners the mesh has. While the view moves, the level drawn is the coarsest
  whose cells are under a pixel, or a coarser one the card draws in time, the
  parts out of sight left out. A quarter of a second after it stops the whole
  mesh is drawn, and then again only where something changed, or now and
  then. Clicks, selections, what is measured and saved are the whole mesh's.
  A card that keeps up draws the whole mesh always, with no levels made.

  Measured in the app's own page, headless Chrome, 1400 × 900, the view
  718 × 645, the 4,355,686 triangle mesh turned with the mouse for 12 s, twice:

  | | Before | After |
  |---|---|---|
  | Drawn by software (SwiftShader), pictures a second | 2.6; 2.2 | 39.2; 33.1 |
  | The longest between two | 833; 903 ms | 278; 63 ms |
  | The line across the view dragged, 62 pictures | 17.4 s | 3.7 s |
  | At rest, the page's own pictures a second | 1.6 | 107 |
  | Memory, the page's process and the card's | 662 and 498 MB | 809 and 653 MB |
  | RTX 5070 Ti, pictures a second | 144 | 144, the memory the same |

  Seen by software: in a bare page of 1200 × 900, zoomed in until the part
  fills it, 14 pictures a second for 3: there it is the pixels that take the
  time, and fewer triangles do not help. With a texture on it, 20 to 37 by how
  busy the computer was. The rectangle took the same
  2,406,038 triangles, twice, before and after. Pictures of it moving and at
  rest looked at: a selection, what is made up in amber (less of it while it
  moves), a texture, the line across the view, side by side, another size, a
  hidden tab. *Not built:* Studio, which draws
  the scan as points but for its regions and its looks.

## What stays on the CPU

- [ ] **GP19 · note · The CAD kernel.** Features, cuts, rounds and the STEP
  export are OCCT, one thing after another on B-rep, and Manifold's mesh
  cuts: no card route. The long "export" gaps in the logs are here (one of
  them a kernel worker that did not answer for 779 s), and so is the fridge
  bracket's run (GP2): 615 of its 694 s in the modelling, the kernel adding,
  editing, comparing and undoing features. They want their own look, apart
  from this plan, and it is where the built-in route's minutes are.
  *One part of it done on 24 December:* the largest Revo mesh, once GP25 let
  it run to its end, spent 17 of its 18 minutes of modelling on finishing a
  profile that fits 23.7 % of the scan, and gained nothing. Under
  `FINISH_FROM` (`details.js`, 25 %) its short sides, leaning walls and
  chamfers are left out now: 157 s of modelling where there were 1095 s, 297 s
  of engine calls for 1334 s. The time of a part that does fit is still where
  it was, but for the rounds' third pass, whose edges are no longer read again.
  *Looked at on 24 December, measured only.* The bench on the built-in route,
  engine 0.15.11, one run at a time, 12 to 40 % of the processor busy with
  other work. Seconds:

  | Part | Whole run | In the engine | Points on the body | Sketch edits | Features added | Compared | Review |
  |---|---|---|---|---|---|---|---|
  | link | 40 | 31 | 1 | 1 | 5 | 7 | 5 |
  | plate | 43 | 31 | 1 | 0 | 3 | 9 | 5 |
  | corner | 62 | 52 | 1 | 1 | 7 | 10 | 6 |
  | block | 71 | 59 | 2 | 4 | 10 | 9 | 8 |
  | hexes | 96 | 82 | 14 | 3 | 6 | 9 | 14 |
  | housing | 314 | 301 | 53 | 132 | 63 | 3 | 14 |
  | bolt | 594 | 549 | 385 | 37 | 37 | 12 | 5 |

  On flat and round parts no one step stands out. The two long ones have one
  each. **The bolt:** "Where the part comes from" (`provenance.js`), 2 500
  points each measured exactly to the body (`reverse_body_probe`), took 385 s,
  two thirds of the run; its thread makes each point 0.15 s. Fewer points
  on a part whose first batch is slow, or a time limit with what was read by
  then, would take most of it off; so would reading them off the mesh, less
  exactly. **The housing:** five sketch edits took 132 s, not looked into.
  Neither is changed here. With the machine busy (84 %) the same bolt took
  606 s.
  *Both mended on 24 December, in the app.* **The points** are taken on the
  part's own STEP faces, which it has already (`facesunder.js`, in a worker):
  the nearest face of each point in 0.05 to 0.4 s, where the kernel was asked
  2 500 times. The faces' triangles stand up to 0.045 mm off the surface. On
  2 500 points of four parts the scan's shares (measured, thin, filled) came
  out the same to the last digit, and the face named was the same at 98 % on
  the plate and the bracket, 97 % on the housing and 85 % on the bolt, the
  feature that made it at 99.6, 99.7, 98.7 and 99.4 %; the others lie on an
  edge between two faces. A feature's share moved by up to 1.6 points on the
  housing and 1.2 on the bolt, the count of faces the scan hardly saw by one on
  two parts. Where the STEP cannot be read the kernel is asked as before.
  **The sketch edits:** each of the housing's four dimensioned sketches built
  the whole part again (54, 26, 26 and 27 s). The dimensions a sketch takes are
  found on a copy of it that nothing stands on (about 20 ms a try), then all
  the sketches and parameters are set in one edit, the part built once: 53 s
  for 132. Whole runs before and after, the same sizes in tolerance (8/8, 7/7,
  8/8, 7/7): plate 46 and 46 s, bracket 49 and 46, housing 323 and 200, bolt
  600 and 244. What is left of the housing is the kernel's own: its hollow, the
  roof's sheet and the joining of the ribs, 12 to 21 s each.
- [x] **GP25 · P1 · run · The repair of a large mesh.** The largest Revo
  mesh (4.4 million triangles) spent over 44 minutes filling 270 small
  holes and did not finish (GP2). *Done 23 December, in the app alone.* The
  filling itself was never slow: every hole of that mesh in 1.2 s of
  processor time, run on its own. The app asked for it one hole at a time,
  because two of the 270 are the open ends of bores and stay open, and every
  call is an edit of the whole mesh: 7 s on the card with the computer quiet,
  spread thinly over counting its open edges, its pieces and the copy drawn,
  with no single waste to mend in the engine. `fillScanHoles` (`holes.js`)
  now asks for the list of rims (`mesh_fill_holes_preview`), reads every one
  wide enough against the scan round it, not only the 40 the engine's
  inspection lists, and names all but the bores' ends in one fill. The marker
  dots' cuts likewise (`markers.js`), on a scan with holes of its own. On
  that mesh, both ways on the same day and engine: 303 calls and 2356 s
  before (the computer busy; about 26 minutes at a quiet one's 7 s a call),
  one call and 12.8 s now, the same 239 holes filled, the same two
  bores left open and the same triangles after (4,359,374). 29 cannot be
  closed, their rims crossing themselves; each was asked for again and again
  before. The part now runs to its end, the first time, in 25 minutes: the
  repair and the reduction 149 s of them, the modelling 18 minutes.
  The rest of the repair is the marker dots' search (about 40 s) and the
  engine's own passes.
- [ ] **GP20 · note · The AI model's turns.** With a cloud model, much of a
  run's clock is the model thinking, which no card here touches; a local
  model is on the card already.
