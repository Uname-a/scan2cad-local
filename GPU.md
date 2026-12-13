<!-- SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary -->
# Scan2CAD Local: work on the graphics card, the plan

Written 13 December 2026. What in the app can run on the graphics card to
make a run faster, in the order worth doing. Ids `GP1` to `GP25`.

**Where it stands.** GP1 and GP2 are done (13 December): a run's result has
its clock, and three parts are timed as they are today. Nothing is on the
card yet. Next: GP3 (the engine's browser on the card).

**What the first numbers say** (GP2): on the built-in route the card can
reach a small share of a run. The deviation map is 39 s of the plate's 99 s,
21 s of the cap's 247 s and 6.6 s of the bracket's 694 s; the bracket's time
is the CAD kernel's (GP19), and the largest Revo mesh never left its repair
(GP25). Phase 1 is still the cheapest thing here and worth doing, but the
kernel and the repair are where the minutes are. A run with an AI model,
which reviews and draws pictures many times over, is not timed yet.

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
- **read · The switches in `desktop/main.cjs`** (`enable-unsafe-swiftshader`,
  `ignore-gpu-blocklist`) are for the app's own windows. The engine runs in
  the Chrome or Edge found on the computer, not in those windows.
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
    45 minutes. It is no timing part until the repair ends (GP25).

  A run stopped this way wrote no result, so no clock: since then a run that
  fails or is cancelled says in its log where its seconds went.

## Phase 1 · The engine's browser on the card

Small, in the app only, and it turns on what the engine already has.

- [ ] **GP3 · P1 · The card first, SwiftShader where there is none.**
  `browserArgs` no longer forces `--use-angle=swiftshader`.
  `--enable-unsafe-swiftshader` stays, so Chromium may still fall back by
  itself. **To check:** that with that one switch left, WebGL is on the card
  and WebGPU has its adapter (seen so far with neither switch).
- [ ] **GP4 · P1 · The engine says what it draws with, and mends itself.**
  After the page is up, the service reads its WebGL renderer and WebGPU
  adapter and logs one line ("Engine graphics: NVIDIA GeForce RTX 5070 Ti" or
  "software"). If the page does not come up on the card, or its graphics
  context is lost twice, the browser is started again on SwiftShader and the
  run goes on.
- [ ] **GP5 · P2 · A setting.** Engine graphics: Auto (the default), Graphics
  card, Software. In the diagnostics bundle with the line from GP4. An
  environment variable forces Software for the tests.
- [ ] **GP6 · P1 · The same results both ways, on each maker's card.** The
  bench parts run on Software and on the card: deviation readings within
  1e-5 mm, the same sizes, fit and angle check. Pictures differ at edges
  only. Each maker's driver compiles the shader its own way, so a near tie
  between two faces may fall the other way from one card to the next: the
  reading in doubles is what has to agree. Tests that compare pictures stay
  on Software; `openpage.test.js` follows the new arguments.
- [ ] **GP7 · P1 · AMD, NVIDIA and Intel, each run.** GP4's line, GP6's
  check and GP9's clock on each row. **To check**, all but the first:

  | Card | System | Where |
  |---|---|---|
  | NVIDIA, a card of its own | Windows | this computer |
  | AMD, built in | Linux | the Steam Deck |
  | AMD, a card of its own | Windows | to find |
  | Intel, built in (Iris Xe) | Windows | the user's laptop |
  | Intel Arc | Windows | to find, if one can be |
  | two cards (GP21) | Windows | to find |
  | any | Edge in place of Chrome | this computer |
  | none | a virtual machine | falls back (GP4) |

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
- [ ] **GP24 · P2 · A driver the browser refuses.** Chromium refuses some old
  Intel and AMD drivers: then there is no adapter and the CPU runs, as
  today. GP4's line says so in words a person can act on ("the graphics
  driver is too old for the browser: update it"). The engine's browser is
  not told to ignore the refusal by default: a refused driver can draw
  wrongly. Whether GP5's "Graphics card" choice may force it: to decide.
- [ ] **GP8 · P2 · The card shared with a local model.** A local model's
  context is planned from the card's free memory (`localModels.js`). The
  engine's buffers are small beside it (tens of megabytes for millions of
  vertices), but **to check** on a 16 GB card with a model loaded: the search
  still runs, and when it cannot it falls back and says so.
- [ ] **GP9 · P1 · Clocked, and written down.** GP2's parts again; the
  README's "GPU switches" paragraph and the changelog say what changed.

## Phase 2 · More of the engine on the card

In Banana Scan, each by the shader's tree walk that `gpuNearest.ts` has.
Only where GP1 shows the time.

- [ ] **GP10 · P2 · Both ways of the deviation.** What is inside the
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
- [ ] **GP11 · P2 · The alignment's closest-point passes.** Each ICP pass
  pairs every sample with the reference, the bulk of the pass, on helper
  workers today (`icpPool.ts`), and not at all past 1.5 million reference
  triangles. On the card: the pairing; the median and the 6×6 solve stay on
  the CPU in doubles.
- [ ] **GP12 · P2 · Wall thickness.** Rays from every vertex through the
  scan's tree (`thickness/parallel.ts`): 720 000 triangles, a 6-ray cone,
  11.2 s on one core and 1.8 s on 16 helpers. A ray walk in the shader.
- [ ] **GP13 · P3 · What else the clock names.** Segmentation, curvature,
  the mesh wrap and Mesh Doctor are per-vertex work that may suit; none is
  planned until GP1 shows it costs.

## Phase 3 · The service's own cloud work

The cleanup and the cloud stages (`server/src/cloud`, `pointcloud.js`,
`closecloud.js`) are neighbour arithmetic over millions of points, which
suits a card, but Node has no WebGPU of its own. The largest piece here.

- [ ] **GP14 · P3 · Which way: decide first.** Three, **to check**:
  1. In the engine's page, by WebGPU: there after phase 1 on every maker's
     card; costs sending the points over (20 million points, 240 MB).
  2. A native helper by CUDA, as the capture branch has
     (`native/capture-helper`): fastest, NVIDIA only, so Linux with AMD and
     Macs keep the CPU.
  3. WebGPU for Node (Dawn's bindings): one code for every card, if it is fit
     to ship in the installer.

  By the rule "Every maker's card", way 2 alone is out: it is way 1 or
  way 3, and CUDA at most beside one of them.
- [ ] **GP15 · P3 · Neighbours.** The grid and its searches (`cloud/grid.js`):
  normals and the plane fitted round each point, the stray-point filter, the
  doubled layers, the smoothing (`cloud/filters.js`).
- [ ] **GP16 · P3 · Scans placed on one another.** The description of each
  point (FPFH), the scoring of the rough fits (RANSAC) and the fine fit's
  pairing (`cloud/register.js`).
- [ ] **GP17 · P3 · The closed skin.** The winding number at every cell of
  the grid, summed over the points (`closecloud.js`).
- [ ] **GP18 · P3 · The cloud's pictures** (`cloud/pictures.js`). Splats into
  a depth buffer; small beside the rest. Likely left as it is.

## What stays on the CPU

- [ ] **GP19 · note · The CAD kernel.** Features, cuts, rounds and the STEP
  export are OCCT, one thing after another on B-rep, and Manifold's mesh
  cuts: no card route. The long "export" gaps in the logs are here (one of
  them a kernel worker that did not answer for 779 s), and so is the fridge
  bracket's run (GP2): 615 of its 694 s in the modelling, the kernel adding,
  editing, comparing and undoing features. They want their own look, apart
  from this plan, and it is where the built-in route's minutes are.
- [ ] **GP25 · P1 · note · The repair of a large mesh.** The largest Revo
  mesh (4.4 million triangles) spent over 44 minutes filling 270 small
  holes and did not finish (GP2). Not work for a card; its own look, in the
  engine's hole filling or in what the app asks of it on a scan this size
  (a limit, fewer tries, reducing first).
- [ ] **GP20 · note · The AI model's turns.** With a cloud model, much of a
  run's clock is the model thinking, which no card here touches; a local
  model is on the card already.
