# Reference bench

Parts whose true sizes are known, run through a running Scan2CAD Local, each
model scored against those sizes. Run it before and after a change, or with
two models, and compare on evidence.

## The parts

Eight synthetic parts (`parts.js`), each a true shape in millimetres turned
into the scan a MetroY would leave: noise of 0.015 mm along the surface,
marker dots standing 0.1 mm proud (6 mm and 3 mm), the faces the scanner did
not see left open, and the part sitting at an angle somewhere in the
scanner's coordinates.

| Part | What it tests |
|---|---|
| `plate` | A machined plate: four Ø6.6 through holes and a Ø20 bore, dots on top, the underside unseen. |
| `bracket` | Sheet metal: a 3 mm L with a pair of Ø5.5 holes in each leg. |
| `shaft` | A turned part, Ø20 / Ø12 / Ø8 and a Ø4 cross hole, given as a point cloud (PLY with normals). |
| `flange` | A disc and boss with a Ø16 bore too deep to scan in its middle, six bolt holes on a 46 mm circle. |
| `link` | A symmetric link with one eye broken off along a rough break, run as a broken part (rebuilt whole). |
| `housing` | Harder: a moulded cover, 2 mm wall, sides drafted 1.5°, a shallow freeform dome, R3 rounds outside, three 1.2 mm ribs inside; open underneath. |
| `bolt` | Harder: an M10 × 1.5 hex bolt, the thread 20 mm long with a chamfered end; stood on its head. Its crest and root diameters are the largest and smallest it comes round its axis. |
| `block` | Harder: chamfered top edges, two M6 counterbores, a pocket; one side scanned twice, the passes 0.35 mm apart (a doubled skin). |
| `wedge` | A block whose top slopes 1 in 3.3, with a smooth lump standing on the slope that no profile makes: the base cut off at the slope, the lump a freeform surface on it. |
| `linklug` | The link again, whose broken eye had a lug the other eye has not: only its photo, from before the break, shows it. |
| `hexplate` | A plate with a pocket for a nut in the underside no scan saw: the scan shows a plain hole, its photo the hexagon. |
| `corner` | Sheet metal bent two ways: a 2 mm sheet with flanges up two edges at right angles to each other, R2 inside, the corner open. Its flat pattern has bend lines square to each other (A4). |
| `hexes` | A plate with a hexagon boss and a hexagon socket, both leaning 25°: no profile makes them, only their faces do (SCANRULER-0.15.md SR7). |

Real parts: a folder with a scan and a `reference.json` whose sizes were
measured on the part with calipers, e.g.
`testdata/own-metroy-fridge-bracket`. A size whose `value` is `null` is
measured on the model and listed to check, not scored. A part given as a CAD
export's STL (`testdata/fulcrum`, `testdata/m12-charger`) is its own true
shape: `"truthMesh": "<the STL>"` scores fit, cover and volume against it,
as for a synthetic part.

## Running it

Start the app (a test profile is best: see the scratch-profile variables in
`desktop/main.cjs`), then:

```
node bench/run.mjs --port 8470 --token <api token> --settings '{"pipeline":{"useLlm":false}}'
node bench/run.mjs --port 8470 --token <api token> --label sol plate flange
node bench/run.mjs --port 8470 --token <api token> ../testdata/own-metroy-fridge-bracket
node bench/run.mjs --compare ../testdata/bench-results/<a>.json ../testdata/bench-results/<b>.json
```

`--settings` is applied for the run and put back after. The synthetic scans
are made on first use into `testdata/reference/` (`node bench/make.mjs`
remakes them); results, with each model's STL, go to
`testdata/bench-results/`. A run with a cloud model costs what its jobs
cost; the table lists it.

`linklug` and `hexplate` have photos, drawn of the true part (`photo.js`), and
are run with them. `--photos no` runs them without, to see what the photo gave;
`--photos hexplate` (a part with photos) gives every part that part's, which are of
another: nothing the scan saw may change. The built-in route does not look at
photos.

Each result keeps the run's clock (`clock`, `src/runclock.js`): the
seconds of each stage, of the app's own calls to the engine, and with an AI
model of its answers waited for and of its tool calls. The table prints them
as **Seconds by stage** under the scores, and `--compare` sets two runs'
side by side. Time a change only back to back with the run before it, on a
computer doing nothing else: the same plate has taken 124 s and 444 s.

## What is scored

The part as drawn: the run's print clearance (which loosens threads in the
STL on purpose) is set to 0 while the bench runs, and put back after.

- **Sizes in tolerance:** each size measured on the exported STL, the way
  calipers would — `thickness` (the solid along a line through a point),
  `gap` (the empty space), `extent` (first face to last), `diameter` (rays
  from the axis out to a hole, or from outside in to a boss; a circle fitted
  where they land), `spacing` (between two round faces' axes). Within the
  run's tolerance, or a size's own `tol`.
- **Holes through:** how many holes go through the model, of those that
  should ("7/7"), counted by the Euler number of its STL — wherever they are
  and whatever their shape — and how many of its walls are too thin to be any
  ("1/7 (6 skins)", `src/fins.js`). A cut that stops a micrometre short of a
  face closes its hole and no size shows it: the flange of 24 December had six
  so, every size right. What each synthetic part should have stands with it
  (`through` in `parts.js`); a real part's comes of its true mesh, or of
  `through` in its `reference.json`. A part with a hole closed, or one too
  many, is named under the table.
- **Fit:** the share of the model's surface within tolerance of the true
  surface (synthetic parts).
- **Cover:** the share of the true surface the model has within tolerance —
  where the scanner saw it, where it did not, and what was broken off.
- **Volume:** the model's against the true part's.

The model is measured in the run's axes and the reference's places are moved
there by the run's alignment (`result.frame`), so a part scanned at any
angle, in any units, is measured where it is.

## First results

17 November 2026, the app at e401c2c:

| Run | Sizes in tolerance | Cost | Time |
|---|---|---|---|
| Built-in route (no AI model) | 6 of 29 | $0 | 5 min |
| GPT-6.1 Sol (OpenRouter) | 29 of 29, every surface within ±0.1 mm | $1.80 | 16 min |

The shaft failed in both: a point cloud whose end was not scanned did
not wrap. Since it is closed by its normals, GPT-6.1 Sol gets its 6 of 6
sizes too ($0.54), 35 of 35 in all.

The harder three, the same day:

| Part | Built-in route | GPT-6.1 Sol | Cost | Time |
|---|---|---|---|---|
| `housing` | 4 of 8, the draft and the inside missed | 8 of 8, every surface within ±0.2 mm | $0.66 | 8:44 |
| `bolt` | 3 of 7, no hex, no thread | 7 of 7, 98.9 % of the surface within ±0.1 mm | $0.60 | 10:35 |
| `block` | 6 of 11, counterbores and pocket missed | 11 of 11, the doubled side ignored | $0.48 | 3:52 |

The thread is where a model can still fall short; the rest a frontier
model now models within tolerance, so these parts tell a weaker model,
or a change for the worse, from a good one.

## Writing a reference.json

```json
{
  "title": "…",
  "scan": "part.stl",
  "units": "mm",
  "job": { "broken": { "mode": "whole" } },
  "dims": [
    { "name": "Bore Ø", "kind": "diameter", "side": "inner", "at": [x, y, z], "axis": [0, 0, 1], "value": 20 },
    { "name": "Thickness", "kind": "thickness", "at": [x, y, z], "dir": [0, 0, 1], "value": 6, "tol": 0.05 }
  ]
}
```

Places are in the scan file's own coordinates and units: `at` a point inside
the solid (thickness), in the empty space (gap, a hole's axis) or on a
boss's axis, `dir` / `axis` the direction to measure along or round.

## The cleanup on real scans

`bench/revo.mjs` measures "Clean the scan" on the Revo Scan 6 projects copied
into `testdata/revo/` (out of the repository; it stops and says so where they
are not there). Those scans have no true shape, so a mesh is measured against
the cloud it was made from (`bench/cloudmesh.js`), and an alignment against
Revo Scan's own merge (CLEANUP.md K46).

```
node bench/revo.mjs mesh --port 8631 --token <api token> --quality quick,fine --method closed,open 12a751e2 Merge_05
node bench/revo.mjs align Merge_02 Merge_05
node bench/revo.mjs --compare ../testdata/bench-results/revo-<a>.json ../testdata/bench-results/revo-<b>.json
```

- **mesh**, through a running app: each scan a cleanup job with the preset
  (`--preset`, Standard by default), then meshed each way asked. For each
  mesh: the share of the cloud's points within ±0.1 mm of it, the median and
  95th percentile, the share of the mesh lying over 1 mm from any point
  (drawn across what was not scanned, or a thin wall filled solid), the
  triangles, faults left, the area drawn across, and the time. With no scan
  named, the six of K15 and Merge_05. `--no-normals` takes each scan's
  normals out before it goes in, as an XYZ export brings none, so the
  cleanup guesses them (K50).
- **align**, in its own process: each merge's sources aligned by the app's
  own alignment, then each fitted closely onto Revo's merged cloud: how far
  that moved it, and the share of it on the merge. `--seed n` moves the
  seeds its samples are drawn with, to see how steady a fit is (K58).

A scan is named by the start of its folder's name or a part of it. Results
go to `testdata/bench-results/revo-*.json`. Each mesh takes a minute or two:
run it on a quiet machine.

## Real captures in one press, before a merge

`bench/captures.mjs` builds real captures from their raw clouds by the built-in
route, in one press (`bench/onepress.mjs`, CLEANUP.md K80), and holds each part
against the figures kept in `bench/captures.json`: the share of the scan within
tolerance, cover and fit. It ends with 1 where one is 2 points or more worse, or
made no part. No test does this, as the scans are not in the repository
(`testdata/revo/`, or where `SCAN2CAD_REVO` says); without it, a capture went
from 83 % to 22 % and was found by chance.

```
node bench/captures.mjs
node bench/captures.mjs f3759c9c 72f3b78a
node bench/captures.mjs --keep f3759c9c
```

**Run it before a change to the built-in route, the cleanup or the engine's pin
is merged**, with the engine to be pinned in `SCANLOCAL_ENGINE_DIR` if it is not
the checkout's own. It starts an app of its own on scratch folders and on three
ports from `--port` (8876), and stops it after; it calls no AI model. Each capture
takes 10 to 40 minutes: name the ones a change can reach. `--keep` writes the new
figures, for a change meant to move them; say so in its commit. A run that took
half as long again as the kept one is said, not failed.

## The alignment's hard cases

`bench/alignhard.mjs` fits the made-up scenes the alignment found hard, their
true poses known (CLEANUP.md K70), and counts each fit placed right, refused
or placed wrong, the last never allowed: `sheet`, an L whose plate is 1 mm
thick seen from both sides; `thinL`, the same at 2.5 mm, turned over
between scans; `box`, a part 300 × 200 × 100 mm seen from two sides, at
eight scales. Each at three poses (the box at two) and `--seeds n`, 8 by
default. About 4 s a fit.

```
node bench/alignhard.mjs sheet thinL --seeds 4
```
