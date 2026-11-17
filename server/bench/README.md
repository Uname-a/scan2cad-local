# Reference bench

Parts whose true sizes are known, run through a running Scan2CAD Local, each
model scored against those sizes. Run it before and after a change, or with
two models, and compare on evidence.

## The parts

Five synthetic parts (`parts.js`), each a true shape in millimetres turned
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

Real parts: a folder with a scan and a `reference.json` whose sizes were
measured on the part with calipers, e.g.
`testdata/own-metroy-fridge-bracket`. A size whose `value` is `null` is
measured on the model and listed to check, not scored.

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

## What is scored

- **Sizes in tolerance:** each size measured on the exported STL, the way
  calipers would — `thickness` (the solid along a line through a point),
  `gap` (the empty space), `extent` (first face to last), `diameter` (rays
  from the axis out to a hole, or from outside in to a boss; a circle fitted
  where they land), `spacing` (between two round faces' axes). Within the
  run's tolerance, or a size's own `tol`.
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
sizes too ($0.54), 35 of 35 in all. The parts are now too easy for a frontier model to tell models apart; harder parts are to
come (FEATURES, Fix 2).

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
