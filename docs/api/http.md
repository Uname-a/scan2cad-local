<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# The HTTP service

The service is the API the app's own window uses, and the one `scan2cad`,
`scan2cad-mcp` and the Fusion add-in call. It is a Node server on 127.0.0.1
only (port 8470, or a free one), started inside the desktop app or on its own
with `node server/src/main.js`.

Read [README.md](README.md) first: how to find the service, the token, the
conventions and status codes, and what a job's statuses and files are. All
routes are in `server/src/service.js` (`routes`).

In the paths below, `{id}` is a job's id. A job that does not exist answers
`404` with `{ "error": "No such job" }`.

- [State and events](#state-and-events)
- [Jobs](#jobs)
- [A job's results](#a-jobs-results)
- [Before and between runs](#before-and-between-runs): axes, prepare, marks, hints, calipers, units
- [Changing a finished part](#changing-a-finished-part): the feature tree, words, Banana Scan's window, live tries, Studio, versions
- [Your own AI agent](#your-own-ai-agent)
- [The queue and storage](#the-queue-and-storage)
- [Settings](#settings)
- [AI models](#ai-models)
- [The engine and the app](#the-engine-and-the-app)
- [Scanner calibration](#scanner-calibration)
- [Measuring plans](#measuring-plans)
- [Slicing and printing](#slicing-and-printing)
- [Fusion add-in and Claude Desktop extension](#fusion-add-in-and-claude-desktop-extension)
- [Diagnostics](#diagnostics)
- [The window's files](#the-windows-files)

## State and events

### `GET /api/state`

Everything the window needs at once:

| Field | What |
|---|---|
| `version` | The app's version. |
| `settings` | The settings, keys left out (`publicView`): each provider's key is said to be set or not, never given. |
| `providers` | The AI providers the app knows, with their labels and defaults. |
| `llmLocal` | Whether the model set up runs on this computer. |
| `engine` | `{ running, connected, version, tools, busy? }`, or `{ running: false, connected: false }`, or with `error`. |
| `inbox` | `{ folder, running }`. |
| `queue` | As [`GET /api/queue`](#get-apiqueue). |
| `dataDir`, `jobsDir`, `configDir`, `engineDir` | Where things are. |
| `mcp` | How to add `scan2cad-mcp`: `{ command, args, claudeCode, codex, desktop }` (the Claude Code and Codex commands and the Claude Desktop entry, ready to copy). |
| `engineEdit` | A part open in Banana Scan's own window: `{ job, held, since }`, or null. |
| `live` | A part open for live tries, or null. |
| `studio` | A part open in [Studio](#studio-a-part-worked-on-by-hand-studio): `{ job, since }`, or null. |
| `agents` | Outside agents at work: `{ job, name, since, calls, lastCall, by, doing, until }[]`, as [`GET /api/agent`](#get-apiagent). |
| `jobs` | Every job's summary, newest first (as `job` in [`GET /api/jobs/{id}`](#get-apijobsid)). |

The engine's status is the last one known, asked again in the background at
most every 2 s, so this answers at once even while a long engine call runs.

### `GET /api/events`

A stream of [server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html)
(`text/event-stream`). Each event is one `data:` line of JSON. A comment line
(`: ping`) is sent every 20 s to keep the connection open.

| `type` | Fields | When |
|---|---|---|
| `job` | `job`: the job's summary | A job is made or changed: status, stage, progress, anything in its record. |
| `log` | `id`, `line`: `{ t, msg, … }` | A line in a job's log. |
| `event` | `id`, `event` | Something the run did that the window shows as it happens: the AI model's tool calls (`type: "agent"`), turns and spend. |
| `queue` | `queue` | The queue changed: held, released, moved, a job paused. |
| `removed` | `id` | A job was deleted. |
| `asks` | `id`, `job` | A waiting job was found to need the person's OK to an AI model that costs money (`job.asks`, below); once for each time it comes to wait. |
| `placed` | `ids` | Parts were put in a group, taken out of one, or pinned or not (`POST /api/parts/place`). |
| `studio` | `job`, `open` | A part was opened in Studio, or its session there is over. |
| `engine-log` | `line` | A line of the engine's log. |
| `local-progress` | `key`, `runtime`, `id`, `percent`, `status`, `done`, `error` | A model download moving (`POST /api/local/download`). |

From a script, read it with any SSE client, sending the token header:

```js
const r = await fetch(new URL('/api/events', url), { headers: { 'x-scan2cad-token': token } })
for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) {
  for (const line of chunk.split('\n')) if (line.startsWith('data: ')) console.log(JSON.parse(line.slice(6)))
}
```

### `GET /api/whatsnew`

This version's section of the changelog: `{ version, date, items }`.

## Jobs

### `POST /api/jobs`

Make a job (status `draft`). Send its files next, then start it. The answer
is the job's summary.

| Field | Type | |
|---|---|---|
| `name` | string | The part's name (120 characters at most); `part` by default. |
| `description` | string | What the part is: material, process, known sizes (4000 characters at most). |
| `tolerance` | number | Hold the part to ± this many mm, instead of what the app decides. |
| `sprayMm` | number | The scanning spray's thickness, taken off before measuring (0.2 at most). |
| `units` | `mm` \| `cm` \| `m` \| `in` | The file's units, where its header does not say. |
| `checkAxes` | boolean | Stop after alignment (status `waiting`) for the axes to be checked. |
| `broken` | `{ mode: "whole" \| "piece", clearanceMm? }` | A broken part: rebuilt whole, or the missing piece alone with a fit clearance (0 to 1 mm; 0.2 by default). |
| `scanFrame` | boolean | Export in the scan's own coordinates (true) or squared to the axes (false). Left out: as Settings say. |
| `hideNames` | boolean | Keep the part's and its files' names out of what the AI model reads. Left out: as Settings say. |
| `pieces` | boolean | Its files are pieces of one part, merged before modelling. |
| `agent` | `"external"` | Modelled by your own AI agent over `scan2cad-mcp` (or [over HTTP](#your-own-ai-agent)), not the app's model. |
| `route` | `"builtin"` | The built-in route alone: no AI model, nothing spent, whatever Settings say. |
| | `"hand"` | A person models it in Studio: the scan is prepared, then the job waits (status `byhand`) until Studio's [`keep`](#post-apijobsidstudio) ends the run. No AI model. Left out for a cleanup and a check against a CAD part. |
| `purpose` | `cad` \| `print` \| `inspect` \| `sheet` \| `clean` | What the part is for: the files it leads with, and a cut outline for sheet. `clean`: the scan cleaned, nothing modelled ([a cleanup](#a-cleanup)). |
| `project`, `partNumber`, `revision`, `serial`, `customer`, `inspector`, `note` | string | The part's own fields (`partfields.js`; 120, 80, 40, 80, 120, 80 and 1000 characters at most): on the report, the inspection PDF, its JSON and CSV and the CSV of several parts, and found by the list's search. The AI model is not told them. |
| `calibration` | string | A scanner calibration's id, or `"none"`. Left out: the one Settings use for new scans. |
| `cleanPreset` | string | With `purpose: "clean"`: a cleanup preset (`draft`, `standard`, `fine`, or one of yours by its name, Settings `cleaning.presets`). Its first run checks the scan and plays the preset's steps, then makes its mesh: the scan cleaned unattended. One with several scans waits until they are aligned. An unknown name is refused (400). |
| `preset`, `material`, `process` | string | A preset's details, with a material and process over it (`presets.js`): they give the description and, unless `tolerance` is given, the tolerance. |

### `PUT /api/jobs/{id}/files/{name}`

Send one of the job's files: the request body is the file's bytes, as they
are (any content type; `application/octet-stream` is usual). `{name}` is the
file's name, `%`-encoded. Send a scan's sidecars (an OBJ's `.mtl` and
textures) the same way.

- Accepted, by extension (`meshprep.js` `ACCEPTED_EXT`): meshes STL, PLY,
  OBJ, 3MF, and STEP or STP (a CAD part to inspect the scan against); point
  clouds ASC, XYZ, PTS, PCD, PTX, TXT, LAS, LAZ, E57; and sidecars MTL, PNG,
  JPG, JPEG, BMP, WebP. Anything else is `415`. A LAZ of a kind the app does
  not read (point formats 4, 5 and 8 to 10; a LASzip older than its version
  2 items) is taken here but refused by the run, which says how to save it as
  LAS, PLY or E57.
- Up to 4 GiB. Send `Content-Length` where you can: a larger one is refused
  before any byte is read. A body sent in chunks is counted as it comes and
  refused with `413` at the limit.
- The file is written under a temporary name and moved into `input/` only
  once whole, so a broken upload leaves nothing behind.

Answer: `{ ok: true, name, size }`.

### `GET /api/jobs/{id}/photos` and `PUT /api/jobs/{id}/photos`

Photos of the part for the AI model (`photos.js`): what is there where the scan
did not see. They are not measured, and the part is still scored against the
scan alone. A cloud model's provider is sent them, made smaller; the built-in
route and a model set up without vision do not look at them, which the result's
warnings say.

`PUT` sends one: the request body is the file's bytes, a JPEG, PNG or WebP of 25
MB and 64 million pixels at most. What it is, is read from its bytes. A HEIC is
refused (`415`) with how to save it as JPEG. Everything but its picture (the
place, time and camera, words, a small or second picture) is taken out before it
is kept in the job's folder, and its file's name is not kept.

| Query | |
|---|---|
| `shows` | `now` (the default): the part as it was scanned; `before`: before it broke, or another like it; `side`: a side the scan missed. |
| `note` | What to look at in it, 300 characters at most. |
| `change=1` | Given with a change to the finished part, not with its runs: name its `id` in `photos` of [`POST …/model`](#post-apijobsidmodel) or [`POST …/studio/ask`](#post-apijobsidstudioask). |

Answer: `{ photo, photos }`, each `{ id, file, mime, width, height, bytes, shows,
note, change? }`. `GET` answers `{ photos, most }`. A run is given 8 at most, a
part keeps 24 (`409` past that). They cannot be changed while the job waits or
runs (`409`). A run made again, and each part of a scan of several, has its own
copy.

### `GET /api/jobs/{id}/photos/{photo}`, `POST` and `DELETE`

One photo's picture, as it is kept. `POST { shows, note }` changes what is said
of it; `DELETE` takes it away. Both answer `{ photos, most }`.

### `POST /api/jobs/{id}/start`

Queue the job. Answer: its summary. A finished part is built again by Settings
as they are now, with their AI model or, with it off, the built-in route: a
model chosen for it with `/again` counted for that run only. One made on the
built-in route by choice stays on it. A run not finished yet keeps its own
model. The same holds for `/axes` and `/units`.

This call counts as a person's press: the AI models that cost money which the
run may use are agreed to by it, and the answer names them in `pays`, a list as
`["OpenRouter · some/model"]` (the one that makes the part first, then a second
opinion's and a fallback's), or null where nothing is paid. The agreement is
for that run and those models. A job nobody pressed for that would pay a model
is not run: it stays `queued` with `asks`, the same kind of list, and waits
for [the person's OK](#post-apiqueueallow), the jobs behind it going on. That
is so for a scan from the inbox or opened from the file manager, for any job
still waiting when the app is started again, and where Settings' model was
changed after the press to another that costs money. `asks` is null on every
other job.

A part open in [Studio](#studio-a-part-worked-on-by-hand-studio) is not run
from outside it: `start`, `resume`, `axes`, `units`, `prepare` with
`preview`, and a change (`POST …/model`) are refused with 409 and code
`busy` until the part is updated there or its changes discarded.

### `POST /api/jobs/{id}/cancel`

Cancel the job, queued or running. A cancelled run keeps its checkpoint.
Answer: `{ ok: true }`.

### `POST /api/jobs/{id}/pause` and `POST /api/jobs/{id}/resume`

Pause the run under way at its next safe point (between the AI model's turns,
or before modelling begins), its checkpoint saved there. Only a running job
can be paused, and not a change to a finished part. `resume` picks up a
paused or interrupted run from its checkpoint (it waits its turn in the
queue), calls off a pause not yet reached, or offers again a change the app's
stopping cut short. Answer: the job's summary.

### `POST /api/jobs/{id}/again`

Build the part again with another model, as a new job beside it:
`{ provider, model }`, with `provider: "none"` for the built-in route. Answer:
the new job's summary.

### `POST /api/jobs/{id}/name`

Rename the part: `{ name }`. Answer: its summary.

### `DELETE /api/jobs/{id}`

Move the job to the trash, where it is kept for a week. `?forever` deletes it
at once. A running job answers `409`. Answer: `{ ok: true }`.

### `POST /api/jobs/{id}/restore`

Bring a deleted job back from the trash. Answer: its summary.

### `POST /api/sample`

Make and start a job from the app's synthetic sample plate ("Try it with a
sample part"). Needs the engine's note accepted (`409` otherwise). Answer:
the job's summary.

## A job's results

### `GET /api/jobs/{id}`

| Field | What |
|---|---|
| `job` | The job's summary: `id`, `name`, `status`, `stage`, `progress` (0–100), `created`, `finished`, `error`, `description`, `fields` (the part's own, those filled in: `project`, `partNumber`, `revision`, `serial`, `customer`, `inspector`, `note`, `material`, `process`), `tolerance`, `units`, `checkAxes`, `orientation`, `broken`, `scanFrame`, `pieces`, `purpose`, `preset`, `llm` (`{ provider: "external" }` for your agent, `"none"` for the built-in route), `hints`, `calipers`, `prepare`, `interrupted`, `pausing`, `canPause`, `handed` (a part modelled by hand, on its way from Studio to its report), `canHint`, `look` (not yet run: its scan can be looked at first), `usage`, `spent`, `outputs`, `source`, `againOf`, `versions`, and flags for hints, prepare or calipers changed since the last run. |
| `log` | The job's log, the last 400 lines: `{ t, msg, … }[]`. |
| `result` | `result.json` once the run has written it, else null (see [the result](README.md#the-result)). |
| `files` | What `out/` holds: `{ name, size }[]`. |

### `GET /api/jobs/{id}/out/{file}`

One of the part's files from `out/` (`{file}` `%`-encoded; it may hold a
sub-folder). Served with its type; HTML, SVG, Markdown and the rest
sandboxed, pictures and PDFs as they are. `?download` adds
`Content-Disposition: attachment`.

### `GET /api/jobs/{id}/zip`

Every file in `out/`, as one zip named after the part, streamed as it is made.
`404` when it has none yet.

### `GET /api/jobs/{id}/copy`

A copy of the part anyone can open: one HTML file, under 10 MB, with the part in
3D in the deviation's colours, the verdict and its numbers. It fetches nothing
from the net. Made when asked for, in the language and unit set then; a part
whose readings were cleared is shown without the colours. `404` for a part with
no STEP, `409` while it is being worked on.

### `GET /api/jobs/{id}/measure`

What is measured on a finished check of a scan against its CAD part
(`measureroutes.js`): `measure`, the list — `points`, `faces`, `sizes`, each
item with its `id` and `name`, its tolerance (`tolMm`) or its `lower` and
`upper` limit; `inspect`, what was read — each value with `u`, its own ± at
95 in 100, and `verdict`: `in`, `out`, `untold` (within its own ± of a limit)
or `none` (no scan there); `T`, the part's tolerance. Any other job answers
`409`.

- `POST /api/jobs/{id}/measure/points`: `{ name, at: [x, y, z], normal, tolMm }`, on the CAD part in mm; without a normal the surface's own there is taken.
- `POST /api/jobs/{id}/measure/faces`: `{ name, which, tolMm }`, `which` the faces' numbers as `faces/current.bin` has them.
- `POST /api/jobs/{id}/measure/sizes`: `{ name, which, under, over }`: one round face's diameter, or two faces' distance or angle; how far below and above the CAD part's own it may be.
- `POST /api/jobs/{id}/measure/header`: `{ project, partNumber, revision, serial, customer, inspector, note }`, only what is named: the head of the part's papers, printed anew.
- `DELETE /api/jobs/{id}/measure/{item}` takes one off.
- `POST /api/jobs/{id}/measure/under`, `{ at }`: the CAD part's surface nearest a place. `POST /api/jobs/{id}/measure/picked`, `{ which, as }`: what size the faces make (`as: "size"`), or that they can be measured.

A change measures the list again without the engine and answers as `GET` does;
the reports, the CSVs and the record are written anew, the PDF a moment later.

The inspection report as data is among the job's files:
`<part>_inspection.json` (`format: "scan2cad-inspection"`, `layout: 1`) and
`<part>_inspection.csv`, in English, mm and degrees whatever the paper is in:
`project`, `part`, `inspector`, `verdict`, `setBy`, `characteristics` (each with
its limits, `value`, `plusMinus` and `result`: `pass`, `fail`, `cannot be told`
or `not measured`) and `places`.

### `GET /api/jobs/{id}/report`

The part's report as Markdown (`text/markdown`), written as it is asked for:
its lengths in the unit and its words in the language Settings have now. The
file among the part's outputs, `<part>_REPORT.md`, keeps those it was made in.
`404` for a part with no result.

### `GET /api/jobs/{id}/record`

The record behind the part's reports, and what has changed behind them
since: `{ record, file, changed: [{ kind, words }] }`. `changed` lists the
scan files, calibrations and app version that are no longer the ones the
record names. `{ record: null, changed: [] }` for a part with no record.

### `POST /api/parts/csv`, `POST /api/parts/cleanups` and `POST /api/parts/steps`

Several parts at once: `{ ids: [...] }`. `csv` answers a CSV of their results
and their own fields (`Scan2CAD-parts.csv`); its two lengths are in mm, or in
inches where Settings show sizes in them, and its head says which. `cleanups` answers a
CSV of those of them that are cleanups (`Scan2CAD-cleanups.csv`), a line each:
points in and out, what each step took, holes filled and left, the area made
up, the mesh, what the one click was unsure of. `steps` answers their STEPs in one zip
(`Scan2CAD-steps.zip`), with the header `X-Parts-Without` saying how many had
no STEP; `404` when none had one.

### `POST /api/parts/place`

Where parts stand in the list: `{ ids: [...], group, pinned }`. `group` puts
them in the group of that name (60 characters at most; one of that name there
is, its spelling kept), `""` or `null` takes them out of theirs; `pinned`
(`true` or `false`) keeps them at the top. Only what is named changes, and no
folder moves. Answer: `{ jobs }`, their summaries, which carry `group` and
`pinned`. `/api/events` says `{ type: "placed", ids }`.

### `GET /api/jobs/{id}/transcript`

What was sent to the AI model, in order and with sizes (`transcript.js`).
`?download` answers the record itself, `agent/transcript.jsonl`, as NDJSON.

### `GET /api/jobs/{id}/picture`

The part's picture for the parts' list: a PNG of the part alone, seen from an
angle, cut to its edges, its background clear, 400 pixels a side at most. A
finished part's is cut from the sheet of views its run saved, a cleanup's drawn
from its points. Made when first asked for and after each change to a cleanup,
then kept. `404` for a part with nothing to show yet. The summary's `pictured`
says when a cleanup's was last made again; with `?t=` the answer may be cached.

### `GET /api/jobs/{id}/seen/{picture}`

A picture the model saw during its run, named as the transcript names it
(`view-<time>-<n>.png`; also `jpg`, `jpeg`, `webp`, `gif`). A photo the person
gave is named `photo-…`.

### `GET /api/jobs/{id}/sections/{plane}/{level}.svg` and `….dxf`

A section of the part over the scan (`sections.js`): `{plane}` is `XY`, `XZ`
or `YZ`, `{level}` one of the levels the run cut (in `sections.json`). SVG to
look at, DXF for CAD.

### `GET /api/jobs/{id}/regions`

The scan's faces as the run read them (`regions.js`), for the 3D view's
Regions tool: `{ faces, rounds, freeform }`. `404` before a run has read
them. Where regions corrected by hand in Studio stand among them
(`handfaces.js`), also `byHand`: `{ regions, inPlaceOf, was }`, how many, for how
many of the run's own, and how well the part fitted that they were corrected on
(`{ withinT, T }`); and `own`, the run's own faces before that.

### `GET /api/jobs/{id}/scan-points`

The scan's points as the part was built on them, thinned to about 250,000:
raw little-endian float32, `x, y, z` per point.

### `GET /api/jobs/{id}/scan-mesh`

The prepared scan's triangles in the part's axes, thinned to about 400,000, for
the sketch editor (`scanmesh.js`): raw little-endian float32, `x, y, z`, three
corners a triangle. The engine writes them, so the part must be open in it, live
or in Studio: else `409` with `code` `ended`. `204` where the scan came as
points: `scan-points` has them.

### `GET /api/jobs/{id}/deviation/scan` and `…/deviation/reference`

The finished part against the scan, for the 3D view's colours: float32
`x, y, z, d` per reading, on the scan (about 250,000 at most) or on the part
(about 600,000). `d` is in mm, positive where the scan stands outside the
part, NaN where nothing counts.

### `GET /api/jobs/{id}/faces`

The faces of the part's STEP file, for the 3D view (`stepfaces.js`), in the
axes the part is measured in; of a scan checked against a CAD part, that
part's. Binary, little-endian: `S2F1`, the header's
length (uint32), the header (JSON), then positions (float32 `x, y, z` per
corner), normals (the same), triangles (uint32, three corners each) and edges
(float32 `x, y, z` of a segment's two ends). The header has `corners`,
`triangles`, `segments` and `faces`: each face's `kind` (`plane`,
`cylinder`, `cone`, `sphere`, `torus`, `other`), `area` (mm²), `at` (its
middle), `way` (how it faces), `radius` of a cylinder, `meets` (the faces it
shares an edge with) and `tris` (its first triangle and how many). `404` where
the part has no STEP file; `422` where it could not be read.

### `GET /api/jobs/{id}/compare/{other}`

Two runs side by side (`compare.js`): their score, deviation, cost and time.

## Before and between runs

Hints, marks, prepare settings and calipers are kept in the scan file's own
coordinates, and given and taken in the axes the last run left the part in.
So they stay on the same spot when the part is run again in other axes or
units. They can be set while a job waits for its axes or once it has
finished, not while it runs.

A job not yet run can take them too, once its scan has been read for a look
(`GET /api/jobs/{id}/look`, below): they are then given and taken in the
scan's own axes as its file has them, in millimetres. The window does this
for every scan dropped on it, unless `pipeline.lookFirst` is off in the
settings: it uploads the files, shows the scan, and calls
`POST /api/jobs/{id}/start` only when the person presses the button. A job
made over this API runs as soon as it is started, as before.

### `GET /api/jobs/{id}/look` and `GET /api/jobs/{id}/look/shape`

A scan as its file has it, before the job has run (`look.js`). Read from the
file on first asking, with no engine and no AI model; `409` once the job has
run. The summary's `look` flag says whether a job can be looked at.

| Field | |
|---|---|
| `kind` | `mesh`, `cloud`, `step`, or `null` for no scan among the files. |
| `file`, `files` | The scan the run will open; every piece of a part in pieces. |
| `reference` | The STEP the scan is checked against, when one came with it. |
| `triangles`, `points` | How many the file has. |
| `units`, `unitsFrom`, `mmPerUnit` | The units the run will read the file in, and why (`as chosen`, what the file says, or assumed). |
| `unitsFixed` | `true` for a file that states its own units: a choice is not taken. |
| `sizeMm` | Its size in those units, as mm. |
| `unitsHint` | `{ sizeMm, ifInches }` for a part under 8 mm whose units were assumed; else `null`. |
| `shown` | `{ kind: "mesh" or "points", count, thinned }`: what `/look/shape` holds; `null` when nothing is drawn, with `why` (`none`, `step`, `large`, `unread`). |
| `tools` | `{ mark, brush, why }`: whether hints and a box (`mark`) and the brush's marks (`brush`) can be placed before the run. Off (`why`) for a cleanup (`clean`), a part in pieces (`pieces`), a scan far from its file's origin (`far`), or one cleaned into millimetres first (`cleaned`). |
| `job` | The job's summary. |

`/look/shape` is what to draw: float32 `x, y, z` in the file's units, less
`origin`; three corners a triangle for `shown.kind` `mesh`, a point each for
`points`. At most about 400,000 of either: a larger mesh is thinned by
clustering its vertices, a larger cloud taken evenly. `404` when nothing is
drawn.

### `GET /api/jobs/{id}/parts`, `GET /api/jobs/{id}/parts/shape` and `POST /api/jobs/{id}/parts`

Several parts in one scan, before it has run (`partsplit.js`): two laid on
one table, say. `GET` tells them, without the engine or an AI model, some
seconds after the look on a large scan:

| Field | |
|---|---|
| `ask` | Whether the scan holds several parts, and they are not modelled yet. |
| `parts` | `[{ k, size, share }]`: each one's number from 1, its size in mm (the longest side first) and its share of the largest one's surface. Empty for a scan of one part, and where it is not asked: a cleanup, a check, a part in pieces, a broken part, a scan with a box or marks on it. |
| `left` | `{ table, markers, loose }`: what goes into no part. |

`/parts/shape` says of which part each thing `/look/shape` draws is: a byte a
triangle or point, `0` for none. `404` for a scan of one part.

`POST { "parts": [1, 2] }` makes a job of each part named and starts them:
its own triangles or points alone, in the file's units and coordinates, with
the scan's details and the hints that lie on it, exported in the scanner's
coordinates, all in one group. Returns `{ jobs }`, their summaries; each has
`splitFrom: { id, name, k, of }`. The scan's own job stays, not run, with
`splitInto`, their ids. `409` once they are made, or where a box or marks
are set on the scan.

### `GET /api/jobs/{id}/assembly`

One STEP of the parts a scan was taken apart into (`POST …/parts`), each a
component by its own name, where it lay in the scan (`stepassembly.js`): of
the scan's own job or of any of the parts. It holds the parts finished so
far; `404` with fewer than two.

### `GET /api/jobs/{id}/step`

The bodies in the finished part's STEP: `{ file, bodies, schema, systems,
scanner }`, each body `{ n, name, colour, surface }` (`n` from 1, `colour` as
`#rrggbb` or null), the AP Settings asks for, the names of the coordinate
systems it can be written in beside its own, and whether its own are the
scanner's. `404` where the part has no STEP, `409` while
it is worked on.

### `POST /api/jobs/{id}/step`

That STEP again with what is chosen of it, as the answer (`stepchosen.js`);
nothing is kept with the part.

| Field | What |
|---|---|
| `bodies` | Their `n`, or null for all. |
| `what` | `solids` (the default) or `surfaces`: each solid's skin, as a shell. |
| `schema` | `AP214` or `AP242`; without it, what Settings says. |
| `names`, `colours` | `false` leaves them out: each body is then Body 1, Body 2 … |
| `units` | `mm` or `in`. The part keeps its true size; the file says its unit. |
| `system` | One of `systems` by name, `scanner` for the scanner's own coordinates; without it, those of the part's files. `400` for one it does not have. |

A file in inches, of surfaces or in another coordinate system is read back with the CAD kernel and its
faces and area compared before it is given; `400` where they are not the
part's. IGES and Parasolid are not written.

### `POST /api/jobs/{id}/details`

What a job is to be, changed before its first run: any of `description`,
`tolerance`, `sprayMm`, `units` (`mm`, `cm`, `m`, `in`, or `null` for what the
file says), `checkAxes`, `scanFrame`, `purpose` (`cad`, `print` or `sheet`,
for a job that is one of them), the part's own `project`, `partNumber`,
`revision`, `serial`, `customer`, `inspector` and `note`, and, for a cleanup, `cleanPreset` (a preset's name). Only what is named changes. `409` once the job has run. Answer: the
job's summary.

### `POST /api/jobs/{id}/axes`

The part's axes as seen on screen, and the job run with them:
`{ up, x }`, each one of `+x -x +y -y +z -z`. `up` is the direction on the
part as it lies now that is to be +Z, `x` the one to be +X. Either may instead
be a direction of its own, `[x, y, z]` of length 1, at right angles to the
other: for a scan that lies a few degrees askew. A job waiting for
its axes goes on to modelling; a finished one is built again. Answer: its
summary.

### `POST /api/jobs/{id}/prepare`

Prepare the scan before modelling (`prepare.js`):

| Field | |
|---|---|
| `box` | `{ min: [x, y, z], max: [x, y, z] }`: keep only what lies inside (more than 0.1 mm across every way). `null` for none. Set on a job not yet run, it is in the scan's own axes, and the run cuts it there, before it aligns the scan. |
| `smooth` | `none`, `light`, `medium` or `texture` (a textured or lettered surface: bumps up to 3 mm across smoothed away, sharp edges rounded off by up to 0.8 mm). |
| `fillHolesMm` | Fill holes up to this many mm across (0 to 100). |
| `marks` | What is brushed away (`marks.js`): left out, as it is; `null`, none. |
| `preview` | `true`: run to the axes check again, in seconds and with no model, to show the scan as it will be modelled. A job not yet run has nothing to go back to: it is kept for the run, and not started. |

Answer: the job's summary.

### `GET /api/jobs/{id}/mark-points`

The scan's points to brush over, with what is marked so far, as packed bytes
(`server/public/marks.js` `unpackPoints` reads them). `404` when the points
are not kept for this part (run it again first). For a job not yet run they
are the file's own points, where `look`'s `tools.brush` is `true`.

### `POST /api/jobs/{id}/hints` and `DELETE /api/jobs/{id}/hints/{hint}`

Place a hint on the scan for the next run (`hints.js`), or take one off by its
id. Up to 40.

| Field | |
|---|---|
| `kind` | `feature` (what is there, in `text`), `ignore` (an area that is not the part) or `symmetric` (the part mirrors about the plane square to `axis` through `point`). |
| `point` | `[x, y, z]`, mm. |
| `text` | For a feature: "a Ø8 bore, through". |
| `radius` | For ignore: mm round the point, 0.5 to 60 (4 by default). |
| `axis` | For symmetric: `x`, `y` or `z`. |

Answer: the job's summary, with `hints`.

### `POST /api/jobs/{id}/calipers` and `DELETE /api/jobs/{id}/calipers/{reading}`

A length on the scan with what the calipers read (`caliper.js`), or one taken
off by its id. Up to 6.

| Field | |
|---|---|
| `a`, `b` | The two ends on the scan, `[x, y, z]`, more than 0.5 mm apart. |
| `true` | What the calipers read, mm. It must be near the length on the scan, or it is refused with both numbers. |
| `what` | `distance` (the default), `x`, `y`, `z` (across two faces, square to that axis: `b` is moved onto the line from `a`) or `diameter`. |

Answer: the job's summary, with `calipers`.

### `POST /api/jobs/{id}/units`

Run the job again with its file read in other units: `{ units: "in" }`.
Answer: its summary.

## A cleanup

A job made with `purpose: "clean"` ("Clean the scan", CLEANUP.md) models
nothing. Its run reads every scan it holds (point clouds and meshes, a mesh as
its vertices), in mm and with their colour and intensity, and plays its list
of steps on them; the result is written to `out/{name}_clean.ply`. After the
run, the list is changed with the routes below, each played again at once and
the PLY written again. While its run is under way they answer 409.

A **selection** is a shape, never point numbers, so a step stays right when
one before it changes:

| Kind | Fields | |
|---|---|---|
| `screen` | `shape` (`rect` \| `polygon`), `points` (`[[x, y], …]`, −1 … 1, y up), `matrix` (the camera's projection × view, 16 numbers, column-major), `through` (`false`: only what is seen, which needs `viewport` `[w, h]`) | Drawn on the 3D view. |
| `box` | `min`, `max` | |
| `sphere` | `centre`, `radius` | |
| `plane` | `point`, `normal` | The side the normal points to. |
| `plane` | `through` (three markers' centres), `flip?` | The plane through them (K66), the side (b − a) × (c − a) points to, turned round with `flip`. Refused where two are under 2 mm apart, or the third lies under 5 mm (or 5 % of the longest side) off the line through the other two. |
| `scan` | `scan` | Every point of one of the job's scans, by its number. |
| `piece` | `point` | The piece the point is on, the base taken out first (as `…/clean/analyse/pieces` tells them apart); the base where the point is on it. |
| `connected` | `point`, `gap?` | Every point joined to it within the gap (mm; four times the spacing by default). |
| `alike` | `point`, `by`, `within?`, `joined?` (`true`) | What is like the point (K86) by its `colour` (within ΔE 1 to 100; 15), `intensity` (1 to 100 % of the scan's range; 10), `rough` (10 to 900 % more scatter, or that much less; 60) or the way it is `facing` (1 to 90°; 15); joined to it, or with `joined: false` wherever it is. |
| `grow`, `shrink` | `of` (a selection), `by` (mm), `times?` (1 to 1,000; 1) | The selection with every point within `by` of it added, or with every point within `by` of what it leaves out taken off; and that `times` over. At most 200 selections one inside another are read, so a row of the same is one with its `times`. |
| `all` | | |
| `many` | `parts` (selections), `op` (`or` \| `and`) | |

Any of them may carry `invert: true`.

Any of them may carry `shown` too, what of the points was in sight when it was
made: `{ scans?, plane? }`, the numbers of the scans shown and `{ point,
normal }`, the plane whose normal points to the side shown. Only those points
are selected, after `invert` is counted, and with `through: false` a point not
shown covers none behind it. It is kept with the step, so the step selects the
same when it is played again.

### `GET /api/jobs/{id}/clean`

The cleanup as it stands: `{ scans, steps, current, saved, canUndo, canRedo, ops, findings, ready }`.
`scans`: each `{ k, name, count, format, units, bounds, spacing, colors,
intensity, normals, pose, visible, locked }`. `steps`: each `{ id, op, params,
enabled, by, at }`. `current`: what playing them left, `{ count, bounds,
steps: [{ id, before, after, did, error? }] }`. `findings`: what its one click
was unsure of ([below](#get-apijobsidcleanfindings)). `ready`: false until the
run has read the scans.

### `POST /api/jobs/{id}/clean/steps`

Add a step: `{ op, params, before? }`; `before`: the id of the step it goes
before, else it goes last. Answer: the cleanup as above, with `added` (the new
step's id). Every `params` may carry a `note`. Places a step names are points
in space, never point numbers.

| `op` | `params` | What it does |
|---|---|---|
| `delete`, `keep` | `selection` | Delete the selection, or keep only it. |
| `strays` | `strength` (`light` \| `medium` \| `strong`) or `sigma`, `k`, `radius?`, `minNeighbours?` | Points whose distance to their `k` nearest runs past the mean by that many standard deviations; those with fewer than `minNeighbours` within `radius`. |
| `isolate` | `rate` (%, 15), `gap?` (mm), `keep?`, `remove?` (points) | Pieces apart from the rest under `rate` % of the largest; a piece holding a `keep` point stays, one holding a `remove` point goes. |
| `base` | `tolerance?`, `above?` (mm); or `plane` `{ point, normal }`; or `points` (three on the base) and `towards` (a point on the part's side) | The table or turntable the part stood on, found or given, and everything beyond it. |
| `overlap` | `distance?` (mm) | Where passes did not line up, the layer that does not carry the surface on. |
| `markers` | `sizes` (inner diameters, mm; 6 and 3), `find` (`shape`, `colour`, `holes`), `offset` (mm, 0.5), `fill` (true), `reject` (centres), `add` (`[{ centre, d }]`), `files` (true) | Marker dots found, with those the scans' own Revo marker files list (`files`; Revo Scan leaves a flat disc 11 mm across in each one's place), less those near a `reject` point, plus those added, cut out and the place filled. |
| `smooth` | `strength` (0–1, 0.5), `limit` (mm, 0.05), `keepEdges` (true) | Each point moved toward its neighbours' plane, never past `limit`. |
| `simplify` | `method` (`uniform` \| `geometric`), `ratio` (share removed, 0.4) or `spacing` (mm) | One point a cell; `geometric` keeps twice as many where the surface bends. |
| `merge` | `cell` (mm; four of the scans' spacings) | Scans placed on one another: in each cell where several hold the surface, the denser and less scattered kept, the others' points there taken out where it has one near enough to stand for them. Outside the overlap nothing goes. |

### `PATCH /api/jobs/{id}/clean/steps/{step}` and `DELETE /api/jobs/{id}/clean/steps/{step}`

Change a step: `{ enabled }`, `{ params }`, or `{ move: true, before }` (its
place: before that step, or last for `null`). `DELETE` takes it out. Answer: the cleanup.

### `POST /api/jobs/{id}/clean/undo` and `POST /api/jobs/{id}/clean/redo`

The list as it was before its last change (50 kept), and back. Answer: the cleanup.

### `POST /api/jobs/{id}/clean/stop`

Gives up what is being worked out for the cleanup and what waits its turn: a
step played, a look at the cloud, an alignment, a selection. The cleanup stays
as it was, and what was asked answers 409 with `code` `stopped`. A result
already being written is finished. Answer: `{ stopped }`, false where there
was nothing to stop.

One such request a cleanup is worked out at a time, the others in turn (a
selection beside them). One that has run ten minutes, and three more for each
million points the scans have, without getting further is stopped by itself:
409 with `code` `slow`.

### `POST /api/jobs/{id}/clean/lists`, `POST /api/jobs/{id}/clean/lists/{name}`, `DELETE /api/jobs/{id}/clean/lists/{name}`

Keep the list as it stands by name, `{ name }` (five kept, the oldest let
go); make a kept list the list again (undoable); forget one. Answer: the cleanup.

### `POST /api/jobs/{id}/clean/analyse/{what}`

What the cloud holds, read without changing it. `pieces` (`{ first, box? }`):
`{ base, pieces: [{ k, count, min, max, centre, kind, sure }], total, first }`,
`kind` one of `part`, `loose`, `fixture`, `unknown`, and `first` each of the
view's first points' piece (uint16, 65535 for none or the base) in base64.
`dots`: `{ dots: [{ centre, normal, d, how, doubtful }], spacing }`, looked
for off the base. With `{ listed: true }` (the cutting plane, K66): the
marker files' markers alone, even where a markers step took them out, and
the search only where the files give none. `offScan`: how many markers the
files list, where none of them lies on the scan's points. `planes`: `{ planes: [{ k,
name, point, normal }] }`, the cutting planes the scans' own marker files
hold (a P3's), placed with each scan's pose; the files only, never the
cloud (K66). `check`: `{ points, spacing, noise, doubled, base, pieces,
dots, colours, raw, words, steps, mends }`, `steps` the ones `…/clean/tidy`
adds, `mends`: `[{ words, steps }]`, each finding with the steps that mend it
alone (K89).

### `POST /api/jobs/{id}/clean/mesh`

How the mesh is made and written: `{ method, quality, formats, cloudFormats,
wanted, defaults, preset }`, each left out kept as it is.

| Field | | |
|---|---|---|
| `method` | `closed` \| `open` | `closed`: the surface the points' normals close, drawn across what was not scanned and mended by Mesh Doctor; the engine's wrap where that cannot be mended to a closed skin with no faults. `open`: that surface, left open where nothing was scanned. |
| `quality` | `quick` \| `fine` | Made from at most 600,000 or 3,000,000 of the cloud's points, on a closing grid of at most 15 or 30 million cells. |
| `even` | boolean | The mesh as made made again of even triangles (CLEANUP.md K72): about the triangle size given, else its own average edge, smaller where it turns; the size is then not reduced to again. |
| `otherSide` | `null` \| `{ find: true }` \| `{ point, normal }` | For a part that is its own mirror image (CLEANUP.md K91): where there is no scan, the other side's points are brought across the mirror plane, found by the engine, or the one given (where it does not lead the search to a better). Not where the scan shows there is nothing, nor over a hole's mouth. Not for `method` `scan`. |
| `texture` | boolean | Where a scan came textured (OBJ with its MTL, PLY naming a picture, glTF, GLB, FBX): its picture on the OBJ, PLY, 3MF, glTF, GLB and FBX written (CLEANUP.md K63), on unless false. A triangle that is one of the scan's own keeps its UVs; any other is laid on again from the scan's surface nearest it. One picture, `<name>_clean_mesh_texture.png`, beside them; the 3MF holds it in itself. Where no scan came textured but one was taken from a Revo Scan project scanned in colour, still as it was, the texture is made from that project's colour pictures instead. |
| `brightness`, `contrast` | −100 to 100 | Set on the texture's picture; 0 leaves it. The points' colours are not changed. |
| `formats` | of `stl`, `3mf`, `obj`, `ply`, `glb`, `gltf`, `fbx` | The mesh's files; STL always. |
| `cloudFormats` | of `ply`, `xyz`, `asc`, `pts`, `pcd`, `e57`, `obj` | The cloud's files; PLY always. |
| `wanted` | boolean | Make the mesh. |
| `defaults` | true | A mesh with no steps gets the app's: Mesh Doctor's repair, and the holes under Settings' size filled with tangent patches. |
| `preset` | string | With `defaults`: the cleanup preset's repair and hole size in place of the app's. |

Where a mesh is wanted and any of these, or the mesh's steps, change, the job
runs again in the queue: its scans and the cloud's steps as they are, the mesh
made (from the cloud again only where the cloud or the way changed), its steps
played on the engine, read back and written. Answer: the cleanup, with `queued`.
The cleanup's `mesh` holds the settings, `steps`, `stale` (the cloud's steps
changed since it was made) and `current`: `{ triangles, closed, open, holes: {
count, list: [{ number, across, perimeter, centre, fill }] }, doctor: { faults,
kinds }, steps: [{ id, did, error? }], files, how, drawnAcross, area, volume,
box }`; `area` in mm², `volume` in mm³ (null where the mesh is open), `box`
`{ min, max, size }` in mm, all of the STL written;
`drawnAcross`: the mm² drawn across where nothing was scanned, null where it
is not measured (the wrap's bridges). `otherSide`, where asked: `{ point, normal,
rms, matched, from: 'found' | 'refined' | 'picked', points, patches, left: { nothing,
mouths } }`, the points brought across and to how many places, and the places left
out; `ends: true` where only the ends of its faces say where the middle lies, to a few tenths of a
millimetre, and `slid`, how far from where the search left it; or `{ error, points: 0 }` where no
mirror plane was found, or nothing says where it lies. `even`, where asked: `{ from, to, size,
adaptive, deviation: { max, p999, rms }, ms }`, the triangles before and after,
the size in mm and how far the mesh as made lies from the new, mm. `madeUp: { area, share, reach }`: what
of the mesh is made up rather than scanned, each triangle whose middle lies
further than `reach` mm from every cleaned point; the PLY, OBJ, GLB and 3MF are
coloured by it, amber made up and grey scanned; where the points have colours,
each scanned vertex takes its nearest point's. `texture`, where one was laid
on: `{ kept, baked, width, height, picture }`, the triangles that kept the
scan's own UVs and those laid on again, the picture's size and its file; made
from a project's colour pictures, also `from: 'frames'`, `frames` (the pictures
used), `seen` (the triangles coloured) and `unseen` (those no picture saw, left
grey).

### `GET /api/jobs/{id}/clean/madeup`

The made-up marks of the mesh last made, as `application/octet-stream`: a byte
a triangle of its STL, in the STL's order, 1 where made up. Empty where no
mesh was made since the marks were kept.

### `GET /api/jobs/{id}/clean/texture/uv`, `GET …/clean/texture/picture`

The texture laid on the mesh last made, as the page's view takes it
(CLEANUP.md K63). `uv`: `application/octet-stream`, the u and v of each
corner of each triangle of its STL, in the STL's order (6 little-endian
Float32 a triangle, v up from the picture's bottom). `picture`: `image/png`,
the picture those UVs fall in, made smaller where it is larger than 4096 a
side, and without the texture's brightness and contrast: the view sets them
as the mesh's settings stand, so a change shows before the mesh is made
again (the picture written beside the mesh has them). 404 where the mesh
last made has none: no scan came textured nor from a project with colour
pictures, the texture is off, or no format that carries one (OBJ, PLY, glTF,
GLB, FBX) was asked for.

### `POST /api/jobs/{id}/clean/meshsteps`, `PATCH` and `DELETE …/clean/meshsteps/{step}`

The mesh's own steps, as the cloud's are (`{ op, params, before? }`; `{
enabled }`, `{ params }`, `{ move, before }`). Each change makes the mesh again
in the queue.

| `op` | `params` | |
|---|---|---|
| `fillHoles` | `size` (mm, 8) or `of` (holes as `current.holes.list` gives them, each found again by its `centre` and `perimeter`) or `holes` (their numbers) or `at` (a point), `patch` (`tangent` \| `curved` \| `flat`) | Banana Scan's Fill holes. What it filled is in the step's `did.holes`. |
| `leave` | a hole as `current.holes.list` gives it (`centre`, `across`, `perimeter`, `kind`, `normal`) | The hole left open on purpose: no fill by size or kind takes it, whichever comes first. |
| `bridge` | `from`, `to` (points on a hole's rim) | A strip across a large hole, to fill each half after. |
| `smooth` | `size?`, `limit` (0.05), `keepEdges`, `spheres?` (`[{ centre, radius }]`, a brush's strokes) | |
| `simplify` | `ratio` (0.5) or `tolerance` (mm) or `triangles` | Reduced and applied. |
| `islands` | `size` (mm, 3) | Pieces smaller across go. |
| `repair` | `kinds?`, `holePerimeter` (10), `pieceSize` (3), `patch` | Mesh Doctor's repair. |
| `cut` | `plane` (`XY` \| `YZ` \| `XZ`), `offset`, `keep` (`plus` \| `minus`), `cap`; or `point`, `normal`, `cap` | Cut along a plane; `cap` closes the cut with a flat face. With `point` and `normal`, any plane: the side the normal points to stays. |
| `delete` | `selection`, `fill` (false), `patch` (`tangent` \| `curved` \| `flat`) | The triangles selected taken away (below). `fill`: the holes that leaves are closed; an opening the mesh had already, made larger by it, stays open. |
| `keep` | `selection` | All but the triangles selected taken away. |
| `mirror` | `plane`, `offset?`, `mode` (`whole` \| `symmetric`), `keep` | |
| `flip` | | Every triangle turned over. |
| `clearance` | `distance` (mm, 0.2), `direction` (`shrink` \| `expand`) | Every face moved in, or out (K90, as the seven below). |
| `hollow` | `thickness` (mm, 1.2), `mode` (`hollow` \| `thicken`), `side` (`in` \| `out` \| `both`) | A closed part hollowed to a wall; an open surface made a wall. |
| `stretch` | `along` (`X` \| `Y` \| `Z`), `amount` (mm, below 0 takes out), `at?` (mm; the middle) | Cut, and what is past the cut moved out by it. |
| `repeat` | `count` (units put in, below 0 taken out), `along?` | A part that repeats made longer, its ends kept. |
| `bore` | `at`, `diameter` (mm), `current?` (mm), `mode` (`move` \| `boolean`) | A round hole or boss made another diameter; those found on the mesh are in `current.bores` (`[{ kind, at, axis, diameter, length, sweep }]`, null where the engine finds none). |
| `body` | `file`, `how` (`subtract` \| `add` \| `intersect`), `shift?` (mm) | A body sent before (below) cut away or joined. |
| `scaled` | `factor` (0.5), `minWall` (mm, 0.8), `minTopBottom` (mm, 0.6), `grow` (`hidden` \| `both`) | A copy at another scale, walls the scale took under the limits thickened: `<name>_clean_mesh_scaled_50pct.stl` (and `.3mf` where asked for) beside the mesh, which keeps its size, made of it last. `did`: `{ files, factor, size, closed, thickened, thinnestScaled, maxMove, short, thinnest, keptThin, lighter }` (`lighter`: `{ from, to, strays }`, a mesh over 5,000 triangles made lighter first, or null). A part whose scan is such a copy has its `copyScale`. |

A `selection` of a mesh's triangles is written as [a cloud's](#a-cleanup) and
kept as its shape, so the step finds its triangles again on a mesh made
otherwise. A triangle is taken where its middle is in the shape, by a `sphere`
also where it passes within a quarter of the radius of the centre. The kinds `scan`, `item`,
`alike` and `connected` are the points' alone and refused; `piece` is the piece of the mesh
at `point`, corner to corner, none where the mesh is over 5 mm away; `grow` and
`shrink` take `rings` (1 to 50, rings of neighbouring triangles) in place of
`by`, and `times` as a cloud's do; of `shown` only its `plane` counts. What `did` says: `{ removed }`, and
of a delete with `fill` `filled` and `leftOpen`, rims counted. A step that would
leave nothing of the mesh is not played and has an `error`.

### `PUT /api/jobs/{id}/clean/bodies/{name}`

A body for a `body` step, kept with the cleanup under its file's name: a STEP
file, or a closed STL of at most 4,000 triangles; 64 MB at most. Answer:
`{ name }`.

### `POST /api/jobs/{id}/clean/remesh`

The mesh made again as it is asked: after the cloud's steps changed (`stale`),
or a run that failed. Answer: the cleanup, with `queued`.

### `POST /api/jobs/{id}/clean/model`

Send to Scan to CAD (CLEANUP.md K79): a new part made from the cleanup's mesh,
with the cleanup's name, description and tolerance, and started in the queue
for its STEP. `{ purpose }`: what the part is for, `cad`, `print` or `sheet`
(anything else, `cad`). Answer: the new part. 409 when no mesh is made, or the
points have changed since it was.

### `POST /api/jobs/{id}/clean/align`

Where the scans would stand, placed on one another: a proposal, nothing kept.
It works on the cleaned points (the steps played, but no `merge` step). `{ how,
which?, … }`:

| `how` | Fields | |
|---|---|---|
| `auto` | `which` (scans' `k`; the shown ones) | By their shape: each pair tried, the scans joined from the locked ones (the largest where none) along the pairs that share most, then each fitted again to all the others. A scan whose best fit another fits nearly as well (a symmetric part), whose best fit passes through the others or stands off them, or that shares under a tenth with them is not placed, and says why. |
| `pairs` | `move` (a scan's `k`), `pairs` (`[{ from, to }]`, three or more; `from` on that scan, `to` on the others, as they stand), `fine` (true) | By the pairs, refused along a line; with `fine`, fitted closely to the others from there, kept where it lays more of the scan on them. |
| `markers` | `sizes` (inner diameters, mm), `which` | By the marker dots each scan has as read, matched by the distances among them; three in common at least. |
| `picked` | `move`, `onto` (scans' `k`), `from`, `to` (three or more markers picked on each, `[x, y, z]` as they stand, in any order), `fine` (true) | By markers picked by hand (CLEANUP.md K69): each pick lands on its scan's marker within 3 mm (from its marker file, else a dot found), the picks matched by the distances among them (or, as many on each, in the order picked), then every other marker of `move` within 1 mm of one of `onto`'s taken too; with `fine`, fitted closely as `pairs`. |

Answer, for `auto` and `markers`: `{ scans: [{ k, name, placed, fixed, from,
overlap, rms, matched?, ambiguous, why, delta, pose }] }`; for `pairs`: `{ k,
delta, pose, errors, rms, fine: { overlap, rms, used } }`; for `picked`, the
same with `picked`, `snapped` (picks that landed on a marker, on each) and
`matched` (the markers the pose rests on; 0 where only the picks). `delta` moves the
scan from where it stands, `pose` is where it would stand; `why` is
`ambiguous`, `conflict`, `little`, `empty` or `markers`. For `markers`, each
scan placed and not held still also has `onOthers`, the share of it within
three spacings of the other placed scans, and `moved`, true under 0.2: its
markers fit but the part was likely moved on its mat (CLEANUP.md K59). Keep
it with `…/poses`.

### `POST /api/jobs/{id}/clean/poses`

Where scans stand, kept: `{ poses: { k: [16 numbers] } }`, each a turn and a
move (column-major, as three.js keeps a matrix), refused for a locked scan.
One change, one undo; the cloud is played again from the scans so placed, and
kept lists keep the poses by the scans' file names. Answer: the cleanup.

### `GET /api/jobs/{id}/clean/findings`

What an unattended cleanup was unsure of when it checked itself (CLEANUP.md
K75, K81): `{ findings: [{ id, why, share?, name?, at, lit, words, answers,
answered, tool }] }`, empty where nothing was. `why`: `against` (a piece
against the part, kept), `apart` (one apart from it, kept), `taken` (one apart
from it, taken), `clamp` (a block against it, taken), `lost` (part of the part
gone with the steps), `which` (the part told from a piece nearly its size) or
`unplaced` (a scan left out). `words` says it in English; `at` is a place on it
(null for a scan left out, or once the points were moved by `place` or
`scale`). `answers`: those it has, `keep` (it is in the cleaned scan) and
`take` (it is not); one is left out where no step does it cleanly, and `tool`
then names what the page has for it. `answered`: `keep`, `take`, or null while
it is open. The answers are for a finding's own scans, so its `id` is the same
when the same scans are cleaned again.

### `GET /api/jobs/{id}/clean/findings/points`

The points the findings are about, up to 3,000 of each, as `…/clean/points`
packs them: each point's scan is its finding's `lit`.

### `POST /api/jobs/{id}/clean/findings/{finding}`

Answer one: `{ answer: "keep" | "take" }`, or `{ answer: null }` to ask it
again. An answer is a change of the list, one undo: a step added, or the step
it doubts taken back; the one that leaves things as they are changes no step.
`404` for a finding there is not, `409` for an answer it does not have.
A finding is `answered` too once nearly all the points it is about (90 %) are
gone from the cleaned scan, or back in it, by any other step. In the cleanup of
a part that waits for these answers (its `waitFor` is `cleaned`), the change
that settles the last one sends the part on: the cleanup then has `sentTo`, the
part's id.
Answer: the cleanup.

### `GET /api/jobs/{id}/clean/ai`

What the AI model's help can do in a cleanup: `{ on: true, model, local,
vision }` — `local`: the model runs on this computer and the pictures stay
here — or `{ on: false, why }`, `why` being `off` (the AI model switched off),
`switch` (Settings `pipeline.cleanAi` false: its help in cleanups off),
`external` (your own agent: it has `scan2cad_clean`), or `key` (with
`problem`).

### `POST /api/jobs/{id}/clean/ai/{what}`

The AI model's help. It only ever proposes steps; nothing is added until
`…/ai/apply`, except by the assistant. Each call's spend is counted on the
part and the month as a run's is, and refused once the month's limit is
reached for a paid model.

| `what` | Body | Answer |
|---|---|---|
| `pieces` | | Which is the part (K33): `{ pieces: [{ letter, at, count, size, rules, rulesSure, model, sure, why, agree }], base: { rules, model, agree }, steps, ask: [{ letter, …, picture }], pictures, model }`. `steps` holds what the rules and the model agree is not the part and are both sure of (Simple keeps these at once); `ask` the pieces they differ on, each with a close-up (PNG, base64). |
| `words` | `{ text }` | Ask in words (K34): `{ steps: [{ list, op, params }], refused: [{ op, why }], answer }`, the steps checked as the list checks them. |
| `look` | | A second look (K36) at doubtful marker dots and open mesh holes: `{ items: [{ n, what, at, reach, number, is, sure, why, step }] }`, `reach` how far round `at` it goes (mm), `step` what to add for it, or null. |
| `assist` | `{ ask? }` | The assistant (K35): the model works the list with the cleanup's tools until it finishes, the turn limit (Settings' steps, 40 at most) or the spend limit. `{ summary, turns, changes, stoppedBy, spent, view }`. Its steps are in the list, by `ai`, each undoable. |
| `apply` | `{ steps: [{ list?, op, params }] }` | The steps kept, added by `ai`, together, one undo. Answer: the cleanup, with `refused`. |

### `GET /api/jobs/{id}/clean/report`

The cleanup's report as its steps stand (CLEANUP.md K22): a page to print,
or with `?json` its data — `{ name, made, preset, scans, steps: [{ op, by,
enabled, removed, moved, dots, error }], result: { points, of }, moved: {
max, scaled }, inferred: { dotPoints, holesFilled, drawnAcross }, mesh }`.
Each run writes it beside the cleaned scan too, as `{name}_clean_report.json`
and a PDF (HTML where the engine's browser cannot print).

### `GET /api/jobs/{id}/clean/pictures`

Pictures of the cleaned cloud, drawn by the service (K32): `{ text, images }`,
`text` the pieces' table, `images` PNGs (base64): six views with the pieces
coloured and lettered and a scale bar, and with `?min=x,y,z&max=x,y,z` a
close-up of that box from three sides.

### `GET /api/jobs/{id}/clean/gaps`

The gap from each point the view shows (`?max_points=`, and `min`, `max` as
for `…/points`) to the nearest point of another scan: `{ values (float32,
base64; NaN where none within reach), gate, reach, spacing, scans: [{ k,
overlap, gap }] }`, `overlap` a scan's share within `gate` of the others.

### `POST /api/jobs/{id}/clean/tidy`

The scan checked and the steps it calls for added together, by the app: one
change, one undo. With `{ preset }`, a cleanup preset (as for `cleanPreset`
above), what the check found is done as the preset says: what it switches
off left, the stray points at its strength, its smoothing and thinning added
last. Answer: the cleanup, with `check` and `preset` (its name, or null).

### `POST /api/jobs/{id}/clean/preset`

The list as it stands kept as a cleanup preset of yours: `{ name, scanner? }`.
Each kind of step the list has, with its numbers, and the mesh's settings,
repair and hole size. A preset of that name is replaced; a built-in preset's
name is refused. Kept in Settings `cleaning.presets` (30 at most), and
remembered as the scanner's in `cleaning.lastFor`. Answer: `{ preset, left,
presets }`, `left` the steps a preset cannot hold (a selection, thinning by
a share, `plane` for points deleted beyond a plane, a mesh step other than
repair and fill: `mesh cut`).

### `PATCH /api/jobs/{id}/clean/scans/{k}`

Show or hide a scan in the 3D view, lock it: `{ visible, locked }`. A locked
scan stays where it is when aligning. With `{ name }` the scan is renamed (80
characters at most; empty, its file's name again), one undo; its `file` in the
cleanup's `scans` stays. Answer: the cleanup.

### `POST /api/jobs/{id}/clean/scans`, `DELETE /api/jobs/{id}/clean/scans/{k}`

A scan added to a cleanup whose scans are read. Send its file first, with
`PUT …/files/{name}`, under a name no file of the cleanup has (`files` in the
cleanup lists them). `POST` then reads every file not read yet and places each
on the scans there, which stay where they are: by its marker list, then by its
shape. The steps there are hold for the scans they were made on (a step's
`scans`, a list of `k`; left out, every scan). In a cleanup the app tidied,
the new scan is tidied too, by steps of its own. Placed for sure, it is
merged; else a step leaves it out and it stands among the `findings`
(`why: "unplaced"`). One undo for all of it. Answer: the cleanup, with
`added: { scans: [k], placed: [k], left: [{ k, name, why }] }`. A file that
cannot be read is deleted again, and nothing is changed.

With `{ "back": k }`, a scan taken out is had back instead (`out: true` in
`files`).

`DELETE` takes a scan out, one undo; the last one cannot be. A scan's `k` is
never given to another.

### `GET /api/jobs/{id}/clean/scans/{k}`

What is left of one scan after the steps, as a PLY to save, where it lies.

### `POST /api/jobs/{id}/clean/split`

A selection of the cleaned points kept by itself, in the same coordinates:
`{ selection, name, to }`. `to: "scan"` (the default) makes it a scan of the
cleanup, one undo: its points become that scan's, and a `delete` step (with
`split`, the new scan's `k`) takes them from the scans they were on. With that
step off the scan is empty; with it taken out, the scan goes too. A mesh made
before is of the same points still. Answer: the cleanup. `to: "cleanup"` makes
a new cleanup of it and starts it, and leaves this one as it is; the selection
`{ "kind": "scan", "scan": k }` does so with one scan. Answer: the new job.

### `PUT /api/jobs/{id}/scans/{name}`, `POST /api/jobs/{id}/scans`

Another scan added to a finished part: of the side it stood on, or a bore the
first scan did not reach. `PUT` sends the file (a mesh or a point cloud) and
answers `{ ok, id, file, size }`; it is kept beside the first scan's files,
never in place of one. `POST` then adds it:

| Field | Type | |
|---|---|---|
| `id`, `file` | string | **Required.** As `PUT` answered. |
| `units` | string | `mm`, `cm`, `m` or `in`, where the file does not say. |
| `pairs` | array | Three to 20 `{ scan: [x, y, z], part: [x, y, z] }`: the same places on the new scan, as its file has them, and on the part, mm in its axes. Left out, it places itself. |
| `across` | number | What calipers read across the part, mm, for a flat part turned over: where the surface both scans have lets the new one slide along one axis, its side is set that far from the first one's, and parallel to it. |
| `shows` | string | `unseen` (the default): the scan shows a side the first did not see, which tells a part's like sides apart. `any`: it may not, and a part that looks the same turned is refused as ambiguous. |
| `rebuild` | boolean | `false`: only measure, and list the places where the part is otherwise. |

Answer: the job, queued as a change to a part is. The scan is placed on the
first: by the pairs, by marker dots both have, where its file put it, or by
shape. Where that is not sure the job's `error` says why and what to do and the
part is as it was, and the job's `refusedScan` keeps the scan (`{ id, file,
units, why, words, along }`; `along`: the one axis it slides along, for
`across`), to be sent again to this route with `pairs` or `across`, until
another is added or it is left out. The part is as it was, too, when the change
is cancelled, the disk is full or the app stops. Placed, its new surface is merged into the part's scan, the
part measured against it with no feature changed, and the part before kept as
a version. `GET /api/jobs/{id}` then has `result.addedScans`, the last one
last: `{ id, file, at, source ("markers", "points", "frame" or "shape"),
across, byHand (what only the points given hold: [{ how, axis }]), overlap,
rms, freshArea, within, places: [{ at, box, area, mean, worst, beyond }],
before (the faces measured, partial and inferred), filled: { of, seen } (of the
places `result.scanAgain` asked for, how many it filled), rebuilt }`; `mean` and
`worst` are mm, above 0 where the scan lies outside the part.

Where there are places, the part is built again there: by the AI model in
Settings, where one is set up (a cloud model costs money), as a change in
words; else by the built-in route, where that built the part and nothing was
changed by hand since. One not mended at
those places, or that fits worse, fails or is cancelled is not kept, and the
job's `error` says so. A later run from the start merges the added scans where they were placed.

### `GET /api/jobs/{id}/scans/{scan}/look`, `GET …/shape`, `DELETE /api/jobs/{id}/scans/{scan}`

The scan a part's `refusedScan` keeps, to place it by hand. `look`: `{ id,
file, kind ("mesh" or "cloud"), shown: { kind, count, thinned } or null,
origin, mmPer }`. `shape`: what the page draws of it, float32 x y z, three
corners a triangle or a point each, in the file's units less `origin`.
`DELETE` leaves it out: its file goes. Answer: the job.

### `POST /api/jobs/{id}/pieces`

For a part scanned in pieces (`pieces: true`): pairs of points that place each
piece on the first, for its next run, passed to Banana Scan's Merge scans in
place of its own search. `{ pairs: { "file name": [{ other: [x, y, z], mesh:
[x, y, z] }, …] } }`, three to 50 a piece, spread over it; `other` in that
piece's file's coordinates, `mesh` the same place on the first piece. `null`
clears them. Answer: the job, with `piecePairs`.

### `POST /api/jobs/{id}/pieces/place`

The part's pieces opened in a cleanup of their own, to be placed by hand
(CLEANUP.md K54): its scans as given, the first the largest as its run takes
them. The one made before is given again while it is kept. Answer: the
cleanup job, with `piecesFor: { job, name, first }`; the part then has
`piecesClean`, the cleanup's id.

### `POST /api/jobs/{id}/clean/pieces`

On such a cleanup: the pieces' places as they stand there kept as the
part's pairs (`POST /api/jobs/{id}/pieces`), four points spread over each
piece and where its place puts them on the first, in mm, stretched by the
part's calibration per axis where it has one. Answer: `{ part (the part's
job), pieces: [{ name, moved }] }`, `moved` false for a piece left where its
file put it.

### `GET /api/jobs/{id}/clean/points`

The result's points for the 3D view: `?max_points=` (1,000 to 5,000,000;
600,000 by default) of them, an even sample of the whole; with `?min=x,y,z&max=x,y,z`,
the first that many inside that box; with `?before`, the scans as read, before
any step; with `?list=name`, what the list kept by that name leaves of the scans,
played for this and not used. Bytes: the count, the total and flags
(1 colour, 2 scan) as three uint32, then x y z as float32, the colours as
bytes, each point's scan as a byte, each part padded to 4 bytes.

### `GET /api/jobs/{id}/clean/moved`

How far each point the view shows lies from where it was read, in mm, less
the steps that put the scan in its axes or scale it. The points are those of
`…/clean/points` with the same `max_points` and box. Answer:
`{ values, reach, most, p95 }`: `values` float32 in base64, NaN where nothing was read
within `reach` mm, `p95` what 95 % of them are within.
`GET /api/jobs/{id}/clean/moved/mesh` gives the same for each triangle of the
mesh, in its STL's order: how far its middle lies off the points' surface.
`409` while there is no mesh.

### `GET /api/jobs/{id}/clean/slice`

The points in a thin slab at a plane, laid flat: `?point=x,y,z&normal=x,y,z`
and `thick` (mm, 0.01 to 50; 0.5 by default). Answer: `{ count, thick, u, v,
flat, scan }`: `u` and `v` the flat's axes, `flat` each point's place along
them from `point`, as float32 pairs in base64, `scan` its scan, a byte each
in base64. Past 150,000 points they are an even sample of the `count`.

### `POST /api/jobs/{id}/clean/select`

How much a selection takes of every point: `{ selection, first, box? }`.
Answer: `{ count, total, size, first }`, `first` a byte for each of the first
`first` points (those inside `box`, with one), 1 where selected, in base64:
the points `…/clean/points` gave, marked. `size`: the box of every point
selected, `{ min, max, size }` in mm, `null` when none is. The points of the
cleanup last asked about, and what its last selections came to, are kept in
memory for three minutes, so a selection that holds the one before (grown,
shrunk, inverted, one more shape joined to it) goes on from there. With
`{ prepare: true, by? }` nothing is selected: the points are read and their
pieces told apart ahead of the first `item` or `piece` and, with `by` (mm),
sorted ahead of the first `grow` by that much; answer `{ prepared: true }`.

## Changing a finished part

### `GET /api/jobs/{id}/model`

The part's feature tree (`model.json`): `{ tree, edits, canRevert }`. `tree`
has `parameters` (`id`, `name`, `expression`, `value`, `unit`) and `features`
(`id`, `name`, `kind`, `status`, `label`, `value`, `unit`, `editable`, and a
sketch's `dimensions`, a pattern's `pattern`: its counts and what drives them).
A feature with more sizes than its one has them in `dimensions` too, their `id`
the field's name: a thin wall's `thin.thickness`, a draft's `draftDeg`, a
shell's own walls' `walls.0.thickness`. `loose` on a thin wall is how many of
its ends no longer reach the part they were carried on to.
A part with a pattern has `bodies` too (`id`, `name`, `faces`). `edits` are the changes made so far. `canRevert` says
whether the part as first built can be returned to. `404` when the part has
no tree.

### `POST /api/jobs/{id}/model`

Queue a change to the finished part. One of:

| Body | What |
|---|---|
| `{ edits: [...] }` | Numbers changed, or a fillet, chamfer or hole added, as in [`scan2cad_set`](mcp.md#scan2cad_set). Checked against the tree before the job is queued; a number that makes more copies in a pattern than the engine can hold is refused, with how many it can. |
| `{ edits: [{ type: "faces", op, faces, whole }] }` | Faces of the part deleted (`op: "delete"`), the faces round them closing the gap, or combined into one (`op: "combine"`), a line, arc or curve drawn in their place where they are pieces of one extruded sketch, else the largest running on over the others. `faces`: each `{ kind, at, way, area }` as `GET …/faces` gives it. `whole: true` (delete) takes the rest of the hole, boss or round each is part of. |
| `{ edits: [{ type: "suppress", id, on }, { type: "remove", id }, { type: "rollback", after }] }` | A feature left out of the part (`on: true`) or brought back (`on: false`), taken out of the list, or the part rolled back to stand as it did after a feature (`after: null`: every feature again). With numbers changed too, those are made first; what is added comes after. Refused where another feature cannot be built without it. |
| `{ edits: [...], preview: true }` | Tried first, measured against the scan, nothing kept. |
| `{ instruction: "…" }` | A change in words, made by the AI model in Settings, whatever the part was built with (under 2000 characters). Needs a model and its key set up. `photos`: the ids of [photos](#get-apijobsidphotos-and-put-apijobsidphotos) given with it. |
| `{ choice: n }` | One of the model's offered choices (`result.agent.finish.choices[n]`) built; with `back: true`, built back as it was first. |
| `{ improve: true }` | A part the built-in route made, improved by the AI model from where it stands. |
| `{ revert: true }` | Back to the part as first built (`<name>_as-built.bananascan`). |

The part is rebuilt from its Banana Scan project, measured against the scan
again, and its files made again; its status becomes `changed`. A change that
cannot be made leaves the part as it was, with `job.error` saying why. Answer:
the job's summary. Refused with 409 and code `busy` while the part is open in
[Studio](#studio-a-part-worked-on-by-hand-studio): a change in words is asked
for [there](#post-apijobsidstudioask) then.

### `GET /api/jobs/{id}/unsent`, `PUT …/unsent`

The edits made under Features and in the sketch editor and not sent yet, kept
beside the part (`unsent.js`), so a reload or a crash does not lose them.

`GET` answers `{ finished, kept: [{ slot, at, state }] }`, the newest first:
only those made on the part as it stands, told by `finished`, when its run
finished (`null` where there is no finished part).

`PUT { slot, finished, state, instead }` writes one: `slot` a name the page
chooses, `finished` as `GET` gave it, `state` what is unsent (`null` takes the
slot away), `instead` another slot to take away in the same writing. Answer:
`{ ok, at }`. `409` with `code` `changed` where the part has changed since.
All of them go once the part is changed or built again.

### `POST /api/jobs/{id}/banana`

Edit a finished part by hand in Banana Scan's own window: `{ action }`.

| `action` | What |
|---|---|
| `open` | Hold the queue (nothing else may use the engine meanwhile) and load the part's project into Banana Scan. `409` while a part is being built. Answer: `{ ok, engineEdit }`. |
| `take` | Save Banana Scan's project, let the queue go, and queue the part to be measured and exported as a change. Answer: the job's summary. |
| `discard` | Let the queue go; the part stays as it was. Answer: `{ ok: true }`. |

Only one part can be open at a time; `/api/state` `engineEdit` says which.

### `POST /api/jobs/{id}/live`

Try a finished part's numbers live, without queueing a change (`live.js`):

| `action` | Fields | What |
|---|---|---|
| `start` | | Open the part on the engine for live tries. |
| `try` | `edits`, `seq`, `faces` | Rebuild with these edits and measure; `seq` orders the answers. `faces: true`: its faces read too. |
| `sketch` | `sketch`, `ops`, `seq`, `cut: { offset }` | Change a sketch over the scan's cut. |
| `stop` | | Let the engine go. |

A step of a sketch the engine does not answer in 20 s is given up: `400` with
`code` `stuck`. The session is over and the engine closed; `start` opens the
part again in a fresh one, and the same `ops` can be sent.

A try ended or the engine busy answers `409` with `code` `ended` or `busy`. A
job that starts takes the engine back from a live try.

### `GET /api/jobs/{id}/live/{seq}/stl`, `…/scan`, `…/reference`, `…/faces`

A live try's files: its shape as STL, and its readings on the scan or on the
part, float32 `x, y, z, d` as the deviation routes give them; its faces as
`GET /api/jobs/{id}/faces` gives them, where the try asked for them.

### Studio: a part worked on by hand, `…/studio`

A finished part opened in a window of its own, where any of the engine's tools
is run on it by hand (`studio.js`). The engine keeps the part open between
calls; nothing reaches the part's files until `keep`. A job waiting to be
modelled by hand (status `byhand`, from `route: "hand"`) opens here too: its
prepared scan, with no body yet. The window is
`/studio.html#job={id}`: the desktop app opens it with
`window.scan2cad.openStudio(id)`, one window a part, and in a browser it is
opened with `window.open('/studio.html#job=' + id)`.

One part can be open at a time. While it is, no job starts (the queue waits,
unpaused), the part itself is not built again or changed from outside
([`start`](#post-apijobsidstart)), no part is opened live or in Banana Scan,
and the engine is not updated. `/api/state` `studio` says which part, and a `studio` event is sent as
it opens and as its session ends, whatever ended it.

An error is `{ error, code }`, `error` a sentence for the person:

| `code` | Status | When |
|---|---|---|
| `busy` | 409 | The engine is wanted elsewhere: a part being built, one open in Banana Scan, another in Studio, an engine update under way; or it was still building after five minutes. |
| `ended` | 409 | This part is not open in Studio: never opened, let go, or the engine's page was lost (then `error` says whether it can be picked up). |
| `stopped` | 409 | The step was stopped by `stop`. (A `call` stopped answers 200 with `stopped: true`.) |
| `engine` | 409 | `GET …/tools` while the engine is not running. |
| `gone` | 400 | The part cannot be opened: not finished, no project, no tolerance, no saved session to pick up. |
| `unchanged` | 400 | `keep` with nothing changed, or on a `byhand` job with nothing modelled yet. The session goes on. |
| `no_solid` | 400 | `keep` while the part has no closed solid. The session goes on. |
| `asking` | 409 | The AI model, or the person's own agent, is [at work on the part](#post-apijobsidstudioask): a tool that changes it, `undo`, `redo`, `reset`, `sketch` and `keep` wait until it is done or stopped. Reading goes on, and so do `stop` and `discard`. |
| `refused` | 400 | `undo` or `redo` with nothing to undo or redo, in the engine's words. |
| `bad`, null, any other | 400 | What was asked makes no sense, or the engine failed. |

#### `GET /api/jobs/{id}/studio`

`{ open, opening, running, state, autosave, canOpen, why }`. Asks the engine
nothing: `state` is the state last read.

| Field | What |
|---|---|
| `open`, `opening` | Whether this part is open in Studio; whether it is still being opened (`state` is then null). |
| `running` | The step under way: a tool's name, or `open`, `undo`, `redo`, `reset`, `shape`, `keep`; else null. |
| `state` | [The state](#the-state-of-a-studio-session), or null. |
| `autosave` | Whether a session saved from a window gone quiet lies beside the part, to be picked up. False while the part is open, and once the part has been changed otherwise since. |
| `canOpen`, `why` | Whether the part could be opened now, and why not: a sentence, or null. |

#### `POST /api/jobs/{id}/studio`

`{ action }`:

| `action` | What |
|---|---|
| `open` | Open the part, `from: "autosave"` the saved session. Answer once it stands in the engine (seconds; a minute on a cold engine): `{ state, T, tools }`, `T` the part's tolerance in mm, `tools` how many the engine has. A part already open answers its state. `left`: the name of the sketch the editor was open on, and had changed, when the window went away; else null. |
| `beat` | The window is still there: send it every 30 s or so. Answer: `{ ok: true }`. Without a beat or a call for three minutes, and with nothing running, the session is saved beside the part and ended. |
| `undo`, `redo` | A step of the engine's own history. Answer: `{ state }`. |
| `reset` | Back to the part as opened. Answer: `{ state }`. |
| `stop` | Stop the step under way, those waiting behind it, and the AI model where it is at work. Answer at once: `{ ok: true, stopped }`, how many. A feature whose build is stopped may be left suppressed: the state says. |
| `sketch` | The window's sketch editor opened on a sketch, said before it moves the rollback bar: `sketch: { id, bar: { to } }`, `to` where the bar stood, null for the end; `sketch: null`: away again. Answer: `{ ok: true }`. A session left, or opened again, with the editor open has the bar put back and the sketch kept as it had got. |
| `save` | The session as it stands saved beside the part, unless it already is: what a step that is given up goes back to (`call`, `step`). Answer: `{ ok: true }`. |
| `keep` | "Update the part": the engine's project saved and the part queued to be measured and exported as a change, noted "Edited in Studio: …" with what was done. On a `byhand` job the run is queued to end instead: checked, reviewed, exported and reported as any run; if that fails or is cancelled the job is `byhand` again, `job.error` says why, and the session is there to pick up. Answer: the job's summary. The session is over. |
| `discard` | End it and keep nothing, any saved session included. A `byhand` job goes on waiting. Answer: `{ ok: true }`. |

#### The state of a Studio session

| Field | What |
|---|---|
| `job`, `since`, `T` | The part, when it was opened (ISO), its tolerance in mm. |
| `seq` | Goes up with every step made, undone or redone; the same `seq`, the same part. |
| `changed` | Whether the part stands otherwise than as kept. |
| `byHand` | Whether this is a prepared scan modelled by hand, with no part made of it yet. `before` is then null, and `fit` too until there is a body. |
| `building` | Whether the engine was still building when this was read. |
| `canUndo`, `canRedo`, `undo`, `redo` | Whether there is a step to undo or redo, and the engine's name for it, or null. The history holds 64 steps. |
| `steps` | How many steps can be undone. |
| `features` | The features in order, each the engine's own row (`id`, `name`, `kind`, `status`, `visible`, and by kind `message`, `value`, `unit`, `exprs`, `uses`, `bodies`, `plane`, `pieces`, `constraints`), with `suppressed` and `rolledBack`. `status`: `ok`, `failed`, `suppressed`, `rolled back` or `not built`. |
| `rollback` | Where the rollback bar stands: `{ at, of }`, `at` features above it. |
| `parameters` | `{ id, name, kind, expression, value, unit, comment?, pinned?, usedBy: [{ feature, fields }] }[]`. |
| `elements`, `dimensions`, `sections` | Fitted and constructed elements, dimensions and section cuts, as `session_state` gives them. |
| `systems` | The coordinate systems named beside the part's own: `{ name, origin, x, y, z }`, in its coordinates. |
| `bodies` | `{ id, name, visible, volume, faces, closed, bounds, solid }[]`. |
| `tree` | The feature tree as [`GET …/model`](#get-apijobsidmodel) gives it, read now. |
| `scan` | `{ fileName, triangles, bounds: { min, max }, pose, points }`, or null. `pose`: where the scan lies now, `{ r, t }` (nine numbers row by row and three: `p' = r·p + t`, mm) from its file's axes, or null as in the file; `points`: the same for the job's [`scan-points`](#get-apijobsidscan-points). `edit`: a number that changes with each edit of its mesh, absent for the scan as opened. |
| `mesh` | The scan's mesh as edited in Studio: `{ edits: string[], against: "opened" \| "edited" }`, what was done and what the part is measured against; null for the scan as opened. |
| `fit`, `before` | `{ withinT, rms }` or null: the last shape's fit against the scan, and the part's as it was opened. `withinT` is % of the scan within ±T. |
| `did` | What was done, a short line each, undone steps left out. What the AI model did begins with `AI model: `. |

#### `GET /api/jobs/{id}/studio/tools`

`{ tools, kinds }`: the engine's tools, but those that open or replace what is
open, and the kinds of feature `reverse_feature_add` takes. Each tool:
`{ name, group, title, description, inputSchema, changes }`; `group` is the
name's first word, for the `reverse` tools the first two (`reverse.body`);
`changes` is false where the tool is known only to read, or to write a file.
Needs no session, but the engine running.

#### `POST /api/jobs/{id}/studio/call`

`{ tool, args, step? }` (up to 8 MB): one tool run on the part, after the steps before
it. A file it reads or writes must lie in the job's `input/` folder. Answer:
`{ ok, json, text, images: [{ mime, data }], error, state? }`. `json` is the
engine's answer, `text` its words where it is no JSON. With a dimension added
(`dimension_add`) comes `trust`, as [`POST …/studio/trust`](#post-apijobsidstudiotrust)
answers it. In that of
`reverse_body_review` the places where a broken part was carried on past its
scan have `pastBreak: true`, as in the job's own review, and `thisSide`
(`{ withinT, leftOutPct }`) is the share within tolerance without the scan
there. A refusal is an answer
too (status 200): `ok: false`, `error` in the engine's words. `state` comes
with every tool that may change the part, and with a refusal that changed it.
`stopped: true`: stopped by `stop`. With `step: true` (the sketch editor's
steps) a call the engine does not answer in 20 s is given up: `lost: true`, the
engine started afresh with the part as it was last saved, `state` that part's.
So is any call whose engine page freezes, or does not hear `stop`; `error` says
what is lost. `undo`, `redo`, `reset`, `keep` and `shape` answer 409 then, with
code `lost` and `state`.

#### `POST /api/jobs/{id}/studio/trust`

How far something read off the scan can be trusted. `{ element }` or
`{ dimension }`, an id. Answer: `{ trust }`. Changes nothing.

| Field | What |
|---|---|
| `u` | A dimension's own ±, in its unit, at 95 in 100: what its fits rest on, by the rule of a check's sizes. `scatter`, `scanner`, `scale`: what of it is the points' scatter, the scanner's error in one place and over a length. |
| `verdict` | With a limit: `in`, `out`, or `untold` where the ± reaches over it. |
| `used`, `sigma`, `coverage` | An element's: the points its fit used, their scatter in mm, and how much was seen (`share`, `roundDeg`, as the engine's `element_evidence` says it). |
| `sizes` | An element's sizes: `diameter`, `tube`, `ring`, `width`, `length`, each `{ value, u }` in mm. |
| `place`, `lean` | The ± of where an element's middle stands, mm, and of its direction, degrees; `lean` null for a ball. |
| `scanner` | Whether the scanner's own error is in it: a check of the scanner is on record with this scan. |
| `why` | No ± can be said, and why: `kind` (a form, a position or a run-out), `numbers` (it rests on what was typed in or picked, or is made of others in a way not followed), `cut` (fitted with a cut-off under 3), `turned` (its direction was laid square to something), `held` (the size was given), `few` (too few points), `apart` (the engine reads it another way). |

#### `POST /api/jobs/{id}/studio/readings`

What lies between two things, on the part and on the scan, and the readings
pinned to the part. One of `{ read }`, `{ pin }`, `{ name: { id, name } }` and
`{ drop: id }`, or `{}` to have the pinned ones read again. Nothing of the part
changes; what is pinned counts as a change to keep, and where it is the only
one `keep` writes the part's papers again and builds nothing.

`read` and `pin` are `{ a, b, anchor }`, `pin` with a `name` too: `b` may be
missing, and `anchor` is `centre`, `near` or `far`, which side of something
round the distance is to. A thing is `{ what: "face", face, at }` (its number in
the shape last sent, and the place clicked), `{ what: "edge", near, faces }`,
`{ what: "point", at, on: "scan" | "part" }` or `{ what: "element", id }`. With
`seq`, the shape's, a face of an earlier shape is refused (400, `bad`).

Answer: `{ reading }` for `read`, else `{ pinned, state }`, the readings with
`id` and `name`. The same list is the job's `result.readings`.

| Field | What |
|---|---|
| `a`, `b` | What each is: `what` (`face`, `edge`, `corner`, `place`, `scan`, `element`), and a face's `kind`, `side` (`bore` or `boss`), `by` (the feature that made it) and `name`. |
| `values` | `{ what, of, unit, part, scan, u, why, before }`: `what` is `distance`, `angle`, `diameter` or `cone`, `of` whose size it is. `part` and `scan` are null where there is none; `u` is the scan's ± at 95 in 100, `why` why there is none (as `…/trust` says it, and `point`: one point of the scan). `before`: the scan no longer lies under the part there, and the value is the last read. |
| `feet` | The two ends of the line it is measured along, or the one place. |
| `gone` | Which of the two is no longer on the part. |
| `unseen` | The scan does not have both. |

#### `PUT /api/jobs/{id}/studio/reference/{name}`

A STEP file, or another scan with a surface (`.stl`, `.ply`, `.obj`, `.3mf`), as a
reference beside the part open in Studio, in place of the one there was, and no
part of it. `?units=` says what a mesh is in: `mm` (left out), `cm`, `m` or `in`.
The engine holds it (`deviation_open_reference` with `beside`): it is one step of
the session, undone as any other, and kept with the part. Answer: `{ state }`,
[the state](#the-state-of-a-studio-session), with its `reference`, null where there is none:

| Field | What |
|---|---|
| `name`, `units` | The file's, and what a mesh was read in; null for a STEP and a 3MF, which say it themselves. |
| `seq` | Another number, other faces. |
| `faces`, `flat`, `triangles`, `size` | How many faces it has, whether there are flat ones to pick, its triangles, and its box in mm. |
| `pose` | Where it stands (`{ r: nine numbers, a row after a row, t: three }`), null as its file has it. |
| `laid` | Whether the scan lies on it as it was laid. An alignment with `carry` takes it along, one without leaves it. |

`GET …/studio/reference/faces?seq=` gives its triangles, as a shape's `faces`.

#### `POST /api/jobs/{id}/studio/reference`

One of these. Each but `compare` is a step of the session; one that fails leaves
the part as it was. All answer `state` too.

- `{ lay: { how, pairs, faces, close, moves } }`: the scan laid on it. `how` is
  `best`, `points` with `pairs` of `{ scan, reference }`, three at least, places as
  they lie now, or `datums` with three of its `faces` by number. `close: false`
  leaves the pairs' own fit. `moves: "reference"` moves the reference to the scan
  instead. Answers `{ laid: { near, within, rms, ambiguous, unsure, mirrored, either, pairs, moved } }`:
  `near` the percentage of the scan within 0.5 mm of the reference, `within` that
  within the part's tolerance, `rms` over the near, mm; `ambiguous`, it
  lies nearly as well another way round; `unsure`, only the engine's own search
  found it; `mirrored`, the percentage within the tolerance were the scan its
  mirror image, where that is clearly more; `either`, the two hands differ by less
  than the scan tells; `pairs`, how far each is left apart.
- `{ compare: "scan" | "part" }`: read against it by the engine, the part's own
  comparison left as it is. Answers `{ compared: { of, near, within, tolerance, rms, mean, min, max, range, image } }`,
  `range` (`low`, `high`) the colours' ends and `image` (`mime`, `data`) a picture from two sides.
- `{ units }`: a mesh read in another unit. `{ home: true }`: back where its file
  has it. `{ remove: true }`: taken away.

#### `GET` and `POST /api/jobs/{id}/studio/views`

How the window was left with this part, and the views kept with it by a name:
`{ views: { last, named } }`, or `{ views: null }`. `last` and each of `named`
(which has a `name` too, 60 characters at most, 50 views) are
`{ views, chosen, camera }`: one or two views, which of them is chosen, and
where they look from. A view is what `public/studio/wearing.js` writes. `POST`
takes the same and answers `{ ok: true }`; it needs no open session, and is no
change of the part.

#### `POST /api/jobs/{id}/studio/step`

The part as it stands in the session, written as a STEP: the fields of
`POST /api/jobs/{id}/step`, with `bodies` by the engine's numbers and `system` by the name it has in the
session (`systems` of the state). The part
need not be kept first. The engine writes solids and patch networks; a body
that is another surface cannot be asked for.

#### `PUT /api/jobs/{id}/studio/files/{name}`

A file for one of the tools to read: a STEP for `reverse_import_step`, sent as
the request's body. It is put in the part's `input/studio/`, apart from its
scans (a STEP among those is the CAD part the next run checks the scan against
instead of modelling), and is gone once the tool has read it or the session is
over. Answer: `{ ok, name, size }`, `name` (`studio/{name}`) being what to
give the tool as its `path`. 415 for a file that is no STEP; 409 with code
`ended` when this part is not open in Studio.

#### `POST /api/jobs/{id}/studio/ask`

A change asked for in words, made by the AI model named in Settings on the
part as it stands in the session (`studioask.js`). Each change it makes is a
step of the session, as one of `…/studio/call` is, to be undone or edited;
nothing is kept until `keep`. This may pay a model.

With `by: "agent"` the person's own AI agent makes it instead, over the app's
MCP server ([below](#a-change-in-studio-made-by-your-own-agent)).

`{ text, about?, by?, agreed? }`: `text` the change, at most 2000 characters;
`about` what the person has picked in the view, in words (400 characters);
`by` `model` (the default) or `agent`;
`agreed: true` that they said yes to this model being used. It is needed once
a session, and again where another model is set up since; without it nothing
is sent to the model. Answered at once, the request begun, as `GET` below.

It is held to the spend limit of one run in Settings, or to what the month's
limit leaves where that is less, to the token limit, and to 25 turns. The
fallback model is not used here. What it spends is added to the part's and
the month's spend, kept or not.

Refused with 409 and `code` `agree` (not agreed to yet), `asking` (a request is
under way), `agent` (the person's agent has another job waiting), `model` (none is set up that the app can call), `limit` (the
month's limit is reached), `sketch` (the sketch editor is open) or `ended`;
with 400 and `bad` for no text, or too much, or another `by`.

##### A change in Studio made by your own agent

Either takes `photos`, the ids of
[photos](#get-apijobsidphotos-and-put-apijobsidphotos) given with the change.

`{ text, about?, by: "agent", agreed: true }` lends the session to the person's
own agent for this one change. `agreed` is needed every time. No model of the
app's is called, none need be set up, and nothing is spent.

The part is then listed by [`GET /api/agent`](#get-apiagent) with
`studio: true`, and taken up by reading its brief
([`GET /api/jobs/{id}/agent`](#get-apijobsidagent)). The agent's calls go
through the session as the app's model's do: one at a time, each change a step
seen in Studio, none of the person's own steps undone. `finish` ends the
change; nothing is checked, exported or kept by it. The person's own changes
wait from the moment it is lent (`asking`).

It is over, what was done left as it is, when:

| Ends | `status` |
|---|---|
| The agent calls `finish` | `done` or `not_done` |
| The person presses Stop (`action: "stop"`) | `stopped` |
| The agent does not take it up in 10 minutes | `never` |
| The agent makes no call for 10 minutes | `away` |
| Studio's window has not been heard from for 3 minutes | `unwatched` |
| The session ends (`discard`, the engine stopped) | |

A call of the agent's after that is answered 409, with how it ended.

#### `GET /api/jobs/{id}/studio/ask`

How it goes, asked for again and again while `running`. With `?seq=`, the `seq`
of the state the caller has: `state` is left out while it is the same.

| Field | What |
|---|---|
| `on`, `why`, `problem` | Whether a model is set up that can be asked; if not, `why`: `off` (none), `external` (the person's own agent) or `key`, `problem` then saying what is wrong with it. |
| `model`, `local`, `cost` | Its name, whether it runs on this computer, and where the price of a call comes from: `local`, `yours`, `table`, `provider` or `none` (not known: no spend limit can stop it). |
| `limit`, `tokens`, `refused` | What a change may spend in US dollars and in tokens, 0 for no limit; why none may be asked for now (the month's limit), or null. |
| `agreed` | Whether the person has said yes to this model in this session. |
| `running` | Whether a request is under way. |
| `agent` | While the person's own agent has the part: `{ taken, calls, lastCall, until }`: whether it has taken the change up, its calls so far, the last one's time, and when it is given up if nothing comes (null while a call runs). Null otherwise. |
| `agentWaits` | `{ come, away }`: the minutes an agent has to take a change up, and may then go without a call. |
| `runs` | The session's requests, oldest first (20 at most), below. |
| `seq`, `state`, `shape` | The [state](#the-state-of-a-studio-session) and its `seq`; the `seq` of the last shape, or null. |

Each of `runs`: `{ id, text, by, model, at, status, doing, said, assumptions, error,
before, fit, turns, cost, costKnown, limit, steps }`. `status`: `running`,
`done`, `not_done` (the model says why in `said`), `stopped`, `spend`, `tokens`
or `turns` (a limit ended it), `never`, `away` or `unwatched` (the person's own
agent, [above](#a-change-in-studio-made-by-your-own-agent)), or `error`;
whatever it is, the steps made stay. `by`: `model` or `agent`; for `agent`,
`model` is null, `taken` says whether it took the change up, and there are no
turns and no cost.
`doing`: the tool it is at. `before` and `fit`: `{ withinT, rms }` before it
and now, or null. `steps`: `{ tool, line, features, fit, solid, undone }[]`, those it
did not take back itself: `line` what was done, `features` the ids of those
made, or else changed, `fit` the fit after it (null until measured, and where
the next came first), `solid` whether the part was then a closed solid,
`undone` whether it has been undone since.

#### `POST /api/jobs/{id}/studio/shape`

The part as it stands, built and read:
`{ seq, bodies?, solid, faces, colours, fit, before, failed }`. `seq` numbers the
shapes of this session (not the state's `seq`); with nothing changed since the
last, the last is answered again. `bodies`: as they are now, given where the
state was read before the engine had built them. `solid: false`: no closed
solid, so no files and no `fit`. `faces` and `colours` say whether those files are there. `failed`:
`{ id, name, message }[]`, the features that did not build. `loose`:
`{ [feature]: n }`, the thin walls of which n ends no longer reach the part they
were carried on to (`looseends.js`). The session is saved
beside the part after each new shape, so an engine page lost costs little.

#### `POST /api/jobs/{id}/studio/body`

A shape's own form, read off its STEP by the CAD kernel, without the engine and
whatever the scan says (`bodyshape.js`). Body: `{ seq }`, one of the latest two
shapes. Answer: `{ bends, edges }`. `bends`: for each corner of the triangles in
the shape's `faces` file, the least and the greatest bend there in 1/mm, positive
where the part bulges out, `null` where the surface says nothing (a sphere's
pole). `edges`: `{ faces: [a, b], kind, deg, bends, at, length, ends }[]`, one for
each edge between two faces: `kind` is `contact`, `tangent` (they turn less than
0.5° into each other) or `curvature` (they bend alike too, within 5 % or a radius
of 1 m), `deg` the most they turn, `bends` how each bends across the edge, `ends`
six numbers a segment. With `{ seq, rays: [{ at, dir, face? }] }`, 1 to 200 of
them, the answer is `{ walls }`: how far the material goes from each place along
its direction, mm, or `null`; `face`, the number of the face the place is on,
counts it from that face itself where the place lies on its triangles. Else `400` with code `bad` or `gone`.

#### `POST /api/jobs/{id}/studio/scan`

The scan whole, written out by the engine for a window that cuts and selects
its triangles itself (`studioscan.js`); the last is answered again while the
scan is the same. Answer: `{ scan: { n, triangles, pose } }`, or `{ scan: null }`
where the scan came as points. `pose` is as in the state: how the scan lay when
the file was written.

#### `POST /api/jobs/{id}/studio/mesh`

`{ edit, given, of?, preview? }`: one edit of the scan's mesh (`studiomesh.js`),
taken into use at once and one step to undo. `edit` is `fill`, `repair`, `islands`, `flip`,
`delete`, `smooth`, `reduce`, `cut`, `defeature`, `remesh`, `sharpen`, `rim` or
`split`; `given` its sizes, mm and degrees, none left out, as a size given stays
the engine's for the next scan. `given.vertices` (`sharpen`: `a` and `b`) are
numbers from the scan whole last written out, `of` its `n`; `400` where the scan
has changed since. With `preview: true` nothing is changed: `defeature`, `remesh`,
`sharpen`, `rim` and `split` only. `edit: "opened"` puts the scan as opened back
in the mesh's place, the part as it stands; the history begins anew.
The session is saved before a `remesh`. An edit stopped that the engine goes on
with is waited for; with all before it saved for 20 s only, then the engine is
started afresh from the save and the answer is the error `lost`, with the state.
`{ against: "opened" | "edited" }` says which of the two the part is measured
against from now on. Answer: `{ ok, json, error, state }`, `json` the engine's
answer. The scan as opened stays in the part's project and is what its review,
report and inspection PDF measure against; the edited mesh is kept beside the
part as `studio-mesh.ply` and put back when the part is opened in Studio.

#### `GET /api/jobs/{id}/studio/scan/{n}`, `…/points`

Its triangles as a binary STL; and its vertices as the engine numbers them
(`{ vertex }` in its tools), float32 x, y, z. Only the last `n`, while the part
is open; else `404`.

#### `GET /api/jobs/{id}/studio/sheet/{body}`

An open surface of the part as it stands, by its body's id: its triangles, one
face thick, as a binary STL in the part's axes, for a window to draw; a surface
is in none of the part's own files. `404` with code `gone` where there is no
open surface by that id.

#### `POST /api/jobs/{id}/chosen`

`{ sketch, chosen: { id, kind, how, was, v?, label? }[] }`: the sizes a sketch was
given that no scan said, from "Size it all" or the numbers beside a dimension
(`chosen.js`). `sketch` is its id or name, `id` a relation's or dimension's;
`how` is `round`, `standard`, `relation` (held level or square) or `zero` (on a
plane of the part); `was` what the scan reads. The report and the result's
`chosen` list those the part still has as they were given.

#### `POST /api/jobs/{id}/studio/together`

`{ calls: { tool, args }[] }`, changes held back in the window, run in order and
built once, at the last (`studiogroups.js`): `reverse_feature_update`,
`_suppress`, `_move`, `_remove` and `reverse_parameter_set`, up to 200. Answers
`{ ok: true, state }`, or `{ ok: false, index, error, state }` where one is
refused: none of them is done then.

#### `POST /api/jobs/{id}/studio/variant`

`{ name, values: { [parameter]: expression }, stl? }`: one variant of the part
(`variants.js`), its parameters set and built, a STEP of it written, an STL too
with `stl: true`, and the part put back as it was, also where the step is
stopped. Answers `{ name, files, volume, size, state }`, mm³ and mm, or
`{ name, error, state }` where it could not be built.

#### `POST /api/jobs/{id}/studio/before`

`{ feature, round: { body, between } }` or `{ feature, rays: { from, dir }[] }`:
read on the part as it stood before that feature (`beforefeature.js`), and the
part put back as it was, also where the reading fails or is stopped. Answers
`{ read, state }` (the engine's `reverse_body_fillet_read` of the edges where the
two sets of faces meet; `null` where they were not found), `{ hits, state }`
(`reverse_body_probe`'s, ray by ray), or `{ error, state }`. No step of the
history, but nothing undone before can be done again after it.

#### `GET /api/jobs/{id}/studio/variants`, `POST …`

The table, kept beside the part: `{ variants: { name, values }[] }`, 60 at most;
the `GET` answers `files: { file, size }[]` too, those made last.

#### `GET /api/jobs/{id}/studio/variants/files/{file}`, `GET …/zip`

One of those files, or all of them in one zip; `?file=`, as often as wanted,
names the ones to take. `404` where there are none.

#### `GET /api/jobs/{id}/studio/groups`, `POST …`

The groups of the History: `{ groups: { id, name, features, folded }[] }`,
`features` the ids of features that stand one after the other. Kept beside the
part; they change nothing of it.

#### `GET /api/jobs/{id}/studio/regions`

The regions the scan was cut into (`studioregions.js`), as last changed:
`{ regions }`, null where there are none, else what the `POST` below took.

#### `POST /api/jobs/{id}/studio/regions`

`{ regions: { key, how, next, regions, labels, corrected } }` keeps them, up to
40 MB; `{ regions: null }` goes back to what the part has. `key` names the mesh
they are of; `labels` is the region of each triangle (0 none), an Int32 each,
gzip, base64; `regions` is `{ id, own, kind, was, name }[]`, `own` where a
person corrected it; `corrected` says what those are in the axes of the scan's
file, mm. They are a draft until `keep` makes them the part's; `close` drops
them. A later run of the part puts the corrected ones in place of what it reads
there itself (`handfaces.js`), and says so in the log and in its warnings where
the part fits the scan less well for it. Answer: `{ state }`.

#### `GET /api/jobs/{id}/studio/shape/{seq}/stl`, `…/scan`, `…/reference`, `…/faces`

The shape's files, as [a live try's](#get-apijobsidliveseqstl-scan-reference-faces)
are given; the latest two shapes', while the part is open. Else `404`.

### Versions

A part keeps its earlier versions as it is changed (`versions.js`).

| Route | What |
|---|---|
| `GET /api/jobs/{id}/versions` | The list. |
| `GET /api/jobs/{id}/versions/compare?a=&b=` | Two versions side by side; each is a number or `now`. |
| `POST /api/jobs/{id}/versions/{n}/back` | Back to version `{n}`. Answer: the job's summary. Refused with 409 and code `busy` while the part is open in [Studio](#studio-a-part-worked-on-by-hand-studio). |
| `GET /api/jobs/{id}/versions/{n}/picture` | Its picture (PNG). `{n}` may be `now`. |
| `GET /api/jobs/{id}/versions/{n}/step` | Its STEP, as `<name>_v<n>.step`. |
| `GET /api/jobs/{id}/versions/{n}/side` | What the two live views need to know of it: `job`, `n`, `name`, `finished`, `withinT`, `T`, `scan` (which scan it was built on, or `null`), `frame` (where that scan lies in its axes), `toRun` (the 4×4, by rows, that brings its STL to its axes, or `null`) and `readings` (whether the readings on the part are kept). `{n}` may be `now`. |
| `GET /api/jobs/{id}/versions/{n}/stl` | Its STL as exported. |
| `GET /api/jobs/{id}/versions/{n}/reference` | The readings on it: float32 `x, y, z, d` each, as `…/deviation/reference` gives them. |

## Your own AI agent

What [`scan2cad-mcp`](mcp.md) calls to run a job modelled by an outside agent.
A job made with `"agent": "external"` is prepared as any other, then holds at
the modelling step with an *agent session*: the brief, and the four tools
`banana`, `banana_batch`, `banana_tools` and `finish`.

### `GET /api/agent`

`{ sessions, coming, held, openers }`. `sessions`: the jobs holding for an agent now,
`{ job, name, since, calls, lastCall, by, doing, until, request }[]`: `by` the
agent's name once it has called, `doing` its last step, `until` when it is
given up if it makes no call, `request` the words to give it. With `studio: true` and `change`, the
person's words, for a [change in Studio](#a-change-in-studio-made-by-your-own-agent),
on a finished part and not one to model. `held`: why no queued job can start
now (`a part is open in Studio`), or null. `coming`: jobs started for an agent
whose scan is still queued, being prepared or waiting for its axes,
`{ job, name, status, stage, created }[]`. `openers`: the agents the app may
open for a job on this computer, `{ id, name }[]`
([below](#post-apiagentsidopen)).

### `GET /api/agents`

The AI apps on this computer that can model with the app, each asked now by
its own command: `{ agents: [{ id, name, maker, found, entry, at, why,
signedIn, lastSeen, command, download, copy, opens, byHand }] }`.
`id`: `claude-code`, `claude-desktop` or `codex`. `entry`: `no` (not
connected), `yes`, `old` (connected to another install, `at`), `other` (another
program's server has the name) or `unknown` (`why`). `signedIn`: null where it
cannot be asked. `command` is what connecting runs, `copy` the copy of the
agent's settings kept from before, `byHand` an agent only a shell could start.
Nothing is changed by asking, and no session of the agent is started.

### `POST /api/agents/{id}/connect`, `disconnect`, `check`

The app's MCP server put in Claude Code or Codex by the agent's own command
(`claude mcp add --scope user`, `codex mcp add`), or taken out again. The
agent's settings file is copied beside itself first
(`<file>.before-scan2cad`). An entry to another install is replaced; one that
is not this app's is left alone (`409`, `other`). `connect` and `check` then
start the app's MCP server as the agent would and ask for its tools; the row
answered has `ready`, and where it is not, `needs`: `sign-in`, `consent` (the
engine's note) or `server`. Claude Desktop has no such command: it opens
[the extension](mcp.md#claude-desktop-extension).

### `POST /api/agents/{id}/open`

`{ job }`: the person's agent opened in a terminal window of its own, the
request for that job in it. `409` where the job waits for no agent, the agent
is not connected (`not-connected`), or the app does not open it
(`not-opened`): so far Codex alone is opened.

### `POST /api/agents/hello`

`{ client }`: what `scan2cad-mcp` says of the agent that calls it.

### `POST /api/jobs/{id}/agent/leave`, `take`

`leave`: the run goes on without the agent; `409` while a call of its runs.
`take`: a part whose run stopped for want of a model's key given to the
person's own agent, from its checkpoint where one was kept.

### `GET /api/jobs/{id}/agent`

With a session open: `{ open: true, brief, calls, since }`, and for a change in
Studio `studio: true` and `change`; reading it takes that change up. Otherwise
`{ open: false, status, stage, external, over, held }`, where `external` says
whether the job was started for an agent at all, `over` how a change in Studio
ended (in words for the agent), or null, and `held` why a queued job cannot
start now, or null.

### `POST /api/jobs/{id}/agent`

One of the agent's calls: `{ name, args, by? }` (`by`: the agent's own name), where `name` is `banana`,
`banana_batch`, `banana_tools` or `finish` and `args` is as
[the MCP tools](mcp.md#tools) take them. The body may be 8 MB.

Answer: `{ content, isError?, images? }`, with `images` as
`{ data (base64), mime }[]`. `finish` answers `{ content, finished: true }`
and the app goes on to review, export and report; for a change in Studio it
answers `studio: true` too, and that is all. Each call is checked by the
guard first ([mcp.md](mcp.md#limits-and-the-guard)); an answer over 40,000
characters is cut, and the cut answer says where the rest is.

`409` when the job holds no session (not started for an agent, still being
prepared, or finished), or when the run was cancelled or paused in the app
mid-call; for a change in Studio that is over, the `error` says how it ended.
With no call for 30 minutes the run goes on without the agent.

## The queue and storage

### `GET /api/queue`

`{ paused, runAt, running, pausing, order, asks }`: whether the queue is held,
until when (ISO, or null), the job under way (or null), whether it is pausing,
the waiting jobs' ids in order, and those of them that wait for the person's OK
to an AI model that costs money: they keep their place, and the others go past.

### `POST /api/queue`

Hold or let go of the queue. The job under way runs on.

| Body | |
|---|---|
| `{ paused: true }` / `{ paused: false }` | Hold it, or let it go. |
| `{ runAt: "HH:MM" }` | Hold it until the clock next shows that time (or a date and time within 30 days): "run tonight". |
| `{ runAt: null }` | Drop the time and let it go. |

The hold and the order are kept in the jobs folder, so a queue held for the
night outlasts a restart. Answer: the queue.

### `POST /api/queue/move`

`{ id, to }`: move a waiting job `up`, `down`, to the `top` or `bottom`, or
to a position (1 is next). Answer: the queue.

### `POST /api/queue/allow`

The person's OK for jobs that wait for one (`asks`). It is theirs to give: an
agent or a script asks them first.

| Body | |
|---|---|
| `ids` | The jobs' ids. Left out: all that wait for an OK. |
| `models` | The models allowed, as the jobs' `asks` name them. Every one a job would use must be in it. |
| `route` | `"builtin"`: build them by the built-in route instead, nothing paid (`models` not needed). Such a run starts from the beginning. |

Answer: `{ jobs, queue }`, the summaries of the jobs let go and the queue. They
run in their turn: a held queue stays held. `409` when none of them waits for
an OK, when one would use a model not named, for the built-in route on a change
in words, and with code `month-limit` when the month's spend has reached its
limit; all of them then keep waiting. `400` for another `route`, or `ids` that
is no list.

### `POST /api/cleanup`

Move old parts' working files to the trash (kept a week):
`{ days, transcripts, pictures, checkpoints, readings, versions, inputs, dryRun }`.
Each one left out is taken from Settings' clean-up rules (by default
transcripts, pictures and checkpoints of parts that ended more than 30 days
ago). Running and queued jobs are not touched. The part's files, record and
log stay. Answer: `{ days, kinds, jobs: [{ id, name, files, bytes }], files, bytes, dryRun }`.

### `GET /api/refusals`

What the engine refused in Studio, or took and could not build, over all the
parts. Each is kept beside its part (`studio-refusals.jsonl`) as it happens and
sent nowhere. Answers `{ total, operations: [{ operation, count, parts, last }],
refusals: [{ job, part, at, outcome, tool, kind, feature, words, ms, by?,
fields }] }`: the operations by how often they failed, the latest 500 refusals
first to last back in time. `outcome` is `refused`, `failed` (the feature stands
and does not build), `broke` (a later feature no longer builds) or `lost` (the
engine stopped answering); `words` are the engine's own. `?format=csv` gives all
of them as a file.

### `GET /api/storage`

The disk the parts use (`storage.js`): each part by size, what the clean-up
rules could take, the trash, and the space left.

### `GET /api/trash` and `POST /api/trash/delete`

What the trash holds, the latest first: `{ entries: [{ id, part, kind, name,
deleted, bytes }] }`; `kind` is `part`, a deleted part whole
([`/restore`](#post-apijobsidrestore) brings it back), or `files`, working
files the clean-up took. `POST { ids }` deletes those entries at once and for
good, and the engine's own recovery copies with them. Links in them are taken
away, not followed. Answer: `{ gone: [{ id, name }], copies }`; `copies` is
`now`, or `later` when the engine's copies go as its page next opens. `400`
for no ids, `404` when one is not in the trash any more (nothing is deleted),
`409` when a file of one is open in another program.

## Settings

### `POST /api/settings`

Change settings: send only what changes, nested as `/api/state`'s `settings`
gives it, and it is merged in. `inboxFromNow: true` with the inbox switched
on leaves the scans already in the folder where they are. Answer: the
settings as `/api/state` gives them. `400` when the inbox folder cannot be
opened.

The groups are `llm`, `reviewer`, `fallback`, `keys`, `prices`, `pipeline`,
`engine`, `inbox`, `presets`, `calibration`, `printers`, `cleanup`, `setup`,
`ui`, `privacy`, `report` and `updates`; their fields and defaults are
`DEFAULTS` in `server/src/settings.js`. A key goes in as
`{ keys: { <provider>: { apiKey } } }` and is never given back; prefer
[`POST /api/check-key`](#post-apicheck-key), which tries it first.

### `POST /api/settings/reset`

Back to the defaults, except what the person set up: keys, the model chosen,
the engine's note, the inbox, presets, calibrations, printers, the report's
company and logo, the first-run setup, and the language and level. Answer:
the settings.

### `GET /api/settings/export` and `POST /api/settings/import`

Settings and presets as a file to move to another computer, keys left out
(`settingsio.js`), and that file read back.

### `PUT`, `GET`, `DELETE /api/settings/logo`

The reports' logo. `PUT` the picture's bytes (PNG, JPEG or WebP, told by its
contents, not its name; `413` over the limit `settings.js` `LOGO_MAX_BYTES`
sets); `GET` it back (`404` when there is none); `DELETE` it.

### `GET /api/inbox/waiting`

The scans already in an inbox folder, asked before it is switched on or moved
(each would be a run): `{ folder, scans }`. `?folder=` for that folder,
`?default` for the default inbox; neither, the one set.

### `GET /api/watched/waiting`

The scans in a watched folder not yet taken, asked before it is switched on
or moved (each would be cleaned at once): `{ folder, scans }`, `scans` a
count. `?folder=` for that folder; none, the one set (`0` when none is set).

## AI models

### `GET /api/models`

The models a provider offers: `{ models }`. `?provider=`, else the one set.

### `POST /api/check-key`

`{ provider, apiKey }`: the key tried with the provider before it is kept, so
a mistyped key never replaces a working one. Answer: `{ models, settings }`.
Refused by the provider: `400` saying so. Without `apiKey`, the key already
kept is tried.

### `POST /api/test-llm`

A short test call to a model: `{ which }`, one of `llm` (the default),
`reviewer` or `fallback`. A model on this computer is loaded first, as a job
would. Answer: what the model said, or `{ ok: false, error }`.

### `GET /api/cost`

What a part costs, about, and this month's spend against its limit
(`cost.js`): `{ provider, model, part, month, cost, tokenLimit }`.
`?provider=&model=` for another model than Settings' (`provider=none`: the
built-in route). `?photos=<n>`: with so many reference photos, what they add is
`part.photosUsd` (`null` where the model's price is not known).

### `GET /api/howlong`

About how long a run takes, from the clocks of past runs by the same route
and the same AI model (`howlong.js`): `{ seconds, runs, scans }`. `?job=<id>`
for a job, or `?scan=<format>:<bytes>` (`scan=stl:1234567`) for each scan not
sent yet, with `purpose` and `agent=external` as `POST /api/jobs` takes them;
several scans are added up. `seconds` is `null` until three such runs are
known, for a cleanup, for your own AI agent and for a run picked up from its
checkpoint.

### Models on this computer

| Route | What |
|---|---|
| `GET /api/local` | What can run here: the hardware, the models installed and offered, each with whether it fits, and the downloads under way. Cached 30 s; `?refresh` asks again. |
| `GET /api/local/runner` | The built-in runner (llama.cpp's `llama-server`) and the GPU it can use. `?refresh` asks again. |
| `POST /api/local/download` | `{ runtime, id }`: download a model. Progress comes as `local-progress` events. |
| `POST /api/local/cancel` | `{ runtime, id }`: stop a download. |
| `POST /api/local/use` | `{ runtime, id }`: use an installed model for the next jobs. Answer: `{ ok, provider, model, contextTokens, fit }`. |
| `POST /api/local/remove` | `{ id }`: delete a model the built-in runner downloaded. |
| `POST /api/local/unload` | Free the built-in runner's memory now. `409` while a job uses it. |

`runtime` is `builtin`, `ollama` or `lmstudio` (`localModels.js` `RUNTIMES`).

## The engine and the app

### `POST /api/engine/start`

Start the engine and pair its page: `{ consent: true }` records the
person's agreement to the engine's note first. Answer: `{ ok: true, status }`,
or `400` with `{ ok: false, code, error }`.

### `POST /api/engine/stop`

Stop the engine. The next job starts it again. `409` while a part is being
built: wait for it, or cancel it, first.

### `GET /api/engine/log`

The engine's last 300 log lines: `{ lines: [{ t, msg }] }`.

### `GET /api/engine-update`

The engine that runs and any update waiting:
`{ running: { which, commit, date, signed, source }, status, pending, last, canUseBundled, waitingFor }`.
`which` is `bundled` or `installed`; `signed` is the key that signed an
installed engine, `bundled`, or null. An update package is installed by the
desktop app alone (Settings → Updates), never over HTTP.

### `POST /api/engine-update/use-bundled`

Go back to the engine built into the app, switched to once nothing uses the
engine. Answer: the same as `GET /api/engine-update`.

### `POST /api/app/quit`

Close the desktop app, a moment after answering. `404` when the service runs
without the desktop shell. `scan2cad` and `scan2cad-mcp` use it to close an
app they started hidden.

## Scanner calibration

Calibrating a scanner: print the calibration part, scan it, measure it with
calipers, and the app works out the scanner's error (`calibration.js`).

| Route | What |
|---|---|
| `GET /api/calibration/part.stl`, `GET /api/calibration/part.3mf` | The part to print. |
| `PUT /api/calibration/scan/{name}` | Its scan as the body (`{name}` the file's name, for its extension), with the caliper readings in the query string, named as `calibration.js` `READINGS` names them, and `units=` where the file does not say. Answer: the scanner's error, with an `id`; the last ten readings are held. `400` for a bad reading (checked before the scan is read), `422` for a scan that cannot be read. |
| `POST /api/calibration` | `{ id, name, apply }`: save a reading under a name; `apply` is `uniform` or `axes`. |
| `POST /api/calibration/{cal}` | `{ apply }`: change how a saved calibration applies. |
| `DELETE /api/calibration/{cal}` | Remove it. |

## Measuring plans

What is measured on a part checked against its CAD part, kept under a name and
run on every next scan of it (`plans.js`, `planruns.js`, `planroutes.js`). A
plan is of one CAD part, to the byte: a job whose STEP is another one fails and
says so. A job is measured by one with `plan`, its id or its name, in
`POST /api/jobs`; the CAD part goes in with it, so only the scan is uploaded.
In the inbox: the folder `Plans/<the plan's name>`, or `{ "plan": "<name>" }`
in the scan's details file.

- `GET /api/plans`: each plan with its `part`, `tolerance`, `items` (how many points, faces and sizes), `onFail`, `held` (the part it stopped at, or `null`), `run` (its folder run) and `tally`.
- `POST /api/plans`, `{ job, name, onFail, asideTo }`: made of what is measured on a finished check. `onFail`: `go-on`, `stop` (the inbox and the folder run wait for `release`) or `aside` (copied to `asideTo`); it holds for a part that fails, cannot be told or could not be measured.
- `GET /api/plans/{plan}`: the same with `measure`, the list, and `history`: a line a run, newest first, `pass` being `true`, `false` or `null` (cannot be told, or not measured: `error`), with each item's value, its ± (`u`) and `verdict`. `charts`: the parts (by `serial`, or counted; one measured again as it came out last) and each named point and size across them, with `drift` towards a limit or `null`, and `capability` (`cp`, `cpk`, `ppk`, each with its ± as `cpU`, `cpkU`, `ppkU`, and `verdict`: `in`, `out` or `untold`) from thirty parts on. `GET /api/plans/{plan}/history.csv`: every run as a CSV. `GET /api/plans/{plan}/lot.csv`: the dimensions with their figures, then the parts with their values.
- `POST /api/plans/{plan}`: `{ name, onFail, asideTo, scanName, tolerance, fields }` (`scanName`: each new scan from a scanner's program whose project has this name, or it with a number behind it, is measured by the plan unasked; one plan a name; `fields`: `project`, `partNumber`, `revision`, `customer`, `inspector`, at the head of every part's papers), or `{ fromJob }`, a part measured by it whose list was changed since. What is measured changed makes a new version (`rev`). `DELETE` takes the plan and its history away, not the parts.
- `PUT /api/plans/{plan}/part?name=<file>.step`: another drawing of the part. Where something measured is not on it, `asked` is `true`, `lost` names it and nothing is changed; sent again with `&leave`, those are left out.
- `POST /api/plans/{plan}/run`: `{ folder, count, hours, fromNow }`, every scan in a folder one after another, until so many or so long; `{ stop: true }` ends it. The files are only read.
- `POST /api/plans/{plan}/release`: go on after `stop`.

## Slicing and printing

| Route | What |
|---|---|
| `GET /api/slicers` | The slicers found on this computer: `{ slicers }`. |
| `GET /api/slicers/{slicer}` | The printers set up in it: `{ machines }`. With `?machine=`: that printer's processes and filaments. |
| `POST /api/jobs/{id}/print` | Slice the finished part's 3MF (or STL): `{ slicer, machine, process, filament, plate, orient, copies, with }`. `copies` (1) of it and one of each part named in `with` (job ids) go on one plate, 50 at most. Answer: `{ slice, minutes, grams, layers, height, bed, warnings, project, parts, picture, supports }`: `picture` whether the job was drawn, `supports` whether it prints any (`null` where it was not drawn). `409` when it is already being sliced or has no 3MF or STL. |
| `GET /api/jobs/{id}/print/{slice}` | The sliced job to save: G-code, or with `?kind=project` the slicer's project, `?kind=picture` a PNG of the job as it will be printed, at an angle and from above. `404` with `code: "again"` when it is no longer held. |
| `POST /api/jobs/{id}/print/send` | `{ slice, printer, start }`: send it to a printer on the network, and start it when `start` is true. Answer: `{ name, started }`. |
| `POST /api/printers` | Add or change a printer (`printers.js`). Its key is taken, never given back. |
| `POST /api/printers/{printer}/test` | Try reaching it: `{ says, state }`. |
| `DELETE /api/printers/{printer}` | Remove it. |

## Fusion add-in and Claude Desktop extension

| Route | What |
|---|---|
| `GET /api/fusion/addin` | The Fusion add-in, `Scan2CAD-for-Fusion.zip`, to unpack and add in Fusion. |
| `GET /api/fusion/parts` | The finished parts the add-in can build: `{ version, parts }`. |
| `GET /api/fusion/parts/{id}` | One part's build plan: its feature tree as steps. `format` is 1; 2 where a sketch has a gear's teeth; 3 where a step is a `body`, brought in from a STEP it carries because Fusion cannot build it (`brought` names them). `404` when it is gone, being changed, or has no tree. |
| `GET /api/mcp/bundle` | `Scan2CAD-Local.mcpb`, the Claude Desktop extension made for this install ([mcp.md](mcp.md#claude-desktop-extension)). |

The add-in (`server/integrations/fusion/Scan2CAD/`) finds the app through the
same control file and sends the token header.

## Diagnostics

### `GET /api/diagnostics` and `GET /api/jobs/{id}/diagnostics`

A zip for support: the job's record, log and transcript (or the app's alone),
the app's and engine's logs, versions, hardware and settings, with no API key
or token in it. `?pictures=0` leaves the AI model's pictures out. The person's own
photos of the part are left out unless `?photos=1` asks for them.

## The window's files

Any path that is not `/api/…` is a file of the window (`server/public/`): `/`
is `index.html`. HTML pages carry a Content-Security-Policy that lets in only
what the service serves.
