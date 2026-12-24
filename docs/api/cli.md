<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# The command line: scan2cad

`scan2cad` turns scans into parts from a terminal or a script: one scan, a
folder of them, a night's batch. It runs them through Scan2CAD Local with the
app's settings, its AI model and its keys. It also holds and orders the
queue, gives the OK to a part that waits for one, pauses and resumes a run, cleans up old working files and makes a
diagnostics bundle.

- Code: `server/bin/scan2cad.mjs`. Under it: the [HTTP service](http.md).
- Installed: `scan2cad.cmd` beside the app on Windows, `scan2cad` on Linux.
  From source: `node server/bin/scan2cad.mjs`.
- It finds the running app through the [control file](README.md#finding-the-app).
  When none is running it starts the app without a window and closes it again
  when the scans are done. Commands that only look or change the queue need
  the app running, except `cleanup` and `diagnostics`, which work on the
  app's files when it is not.
- The person must have opened the app once and accepted the engine's note.

## Scans to parts

```
scan2cad <scan | folder | pattern> ... [options]
```

A folder takes every scan in it. A pattern like `parts\*.stl` (`*` and `?` in
the last part of the path) is expanded by `scan2cad` itself, so it works the
same in every shell. A scan's sidecars (an OBJ's `.mtl` and textures) go with
it.

| Option | |
|---|---|
| `--out <folder>`, `-o` | Where each part's files go: `<folder>/<scan name>/`. By default, a folder beside each scan, `<scan name> CAD`, or `<scan name> CAD (2)` and on when that folder already holds files. |
| `--tolerance <mm>` | Hold the part to this, instead of what the app decides. |
| `--units mm\|cm\|m\|in` | The scan's units, when its file does not say. |
| `--broken whole\|piece` | A broken part: rebuilt whole, or the missing piece alone. |
| `--description <text>` | What the part is: material, process, known sizes. |
| `--photo <file>` | A photo of the part, for the AI model: what is there where the scan did not see. JPEG, PNG or WebP. It goes to the model's provider, unless the model runs on this computer, without the place, time and camera in its file. Each of the three as often as wanted, 8 photos in all, with one scan or the pieces of one part; not with `--clean` or `--route builtin`. |
| `--photo-before <file>` | One of the part before it broke, or of another like it. |
| `--photo-side <file>` | One of a side the scan missed. |
| `--scanner-coordinates` | Export where the part sat in the scan, so the parts of an assembly line up. |
| `--squared` | Export on the part's axes instead. With neither, as the app's settings say. |
| `--pieces` | The scans are pieces of one part (its top and its underside, say): one job, each placed on the largest where they share surface and merged before modelling. |
| `--preset <name>` | A preset's details (material, process, tolerance, description), as saved in the app. An unknown name is refused, with the presets there are. |
| `--clean` | Clean each scan, nothing modelled: the table, loose bits, doubled layers, marker dots and stray points taken, then a mesh made and mended, as the app's cleanup preset says (the one Settings choose for scans dropped to clean, else Standard). The files go to `<scan name> clean`. The engine's note need not have been accepted: nothing goes to an AI model. |
| `--clean-with <preset>` | Clean with this cleanup preset: `draft`, `standard`, `fine`, or one of yours by its name. Implies `--clean`. An unknown name is refused, with the presets there are. |
| `--route app\|builtin` | `app` (the default): the app's AI model as set up. `builtin`: the built-in route alone, no AI model and nothing spent. |
| `--json` | One line of JSON per scan, for scripts (below). Nothing else is printed. |
| `--no-wait` | Queue the scans in the app and return at once. |
| `--quiet`, `-q` | Only each scan's outcome. |
| `-h`, `--help` | The help. |

Where the app's AI model costs money, the line that says a scan is queued names
it: running the command is the go-ahead for it.

```
Queued bracket.stl: it uses OpenRouter · some/model, which costs money
```

Every scan is queued first, then waited for in turn, so the app runs them one
after another. Each line says how the scan came out, its score and time, and
where its files went:

```
[1/2] bracket.stl: met — 98.4 % within ±0.1 mm (4:12) → D:\scans\bracket CAD
[2/2] lid.stl: not done — 91.2 % within ±0.1 mm (6:40) → D:\scans\lid CAD
1 of 2 came out as parts.
```

The outcome words are `met`, `target reached`, `not done`, `changed`,
`failed` (with why), `cancelled`, `waiting for its axes`, `cut short when the
app stopped` and `paused`. Where Settings' AI model was changed to another that
costs money while a scan waited, or the app was started again, it is `waiting for
your OK`, with the model: see [The OK to a paid model](#the-ok-to-a-paid-model).
A scan checked against its CAD part says `pass`, `fail` or `cannot be told` in
place of `met` and `not done`; the last is neither, and the reason stands on
the next line.

With `--clean`, a scan that came out says `cleaned`, with the points kept and
the mesh's triangles:

```
[1/1] bracket.ply: cleaned — 41,880 of 52,113 points kept, a mesh of 83,402 triangles (0:38) → D:\scans\bracket clean
All 1 cleaned.
```

### `--json`

One line per scan, as it finishes:

```json
{"scan":"D:\\scans\\bracket.stl","job":"20261127-143005-a1b2c3","status":"done","withinT":98.4,"tolerance":0.1,"route":"agent","seconds":252,"error":null,"folder":"D:\\scans\\bracket CAD","files":["bracket.step","bracket.stl","bracket_REPORT.md"]}
```

| Field | |
|---|---|
| `scan` | The scan, its full path. |
| `job` | The job's id in the app. |
| `status` | The job's status ([statuses](README.md#jobs-statuses-and-stages)). |
| `check`, `checkWords` | For a scan checked against its CAD part: `pass`, `fail` or `cannot be told`, and the verdict in words. `status` is `not_done` for the last two alike. |
| `withinT` | The share of the scan within ±T of the part, %, or null. |
| `tolerance` | T, ± mm, or null. |
| `route` | `agent`, `profile`, `agent+profile`, `hand` or `inspect`, or null. |
| `seconds` | How long the run took. |
| `error` | Why it failed, or null. |
| `folder` | Where its files were copied, or null when it has none. |
| `files` | Their names. |
| `pays` | The AI models that cost money the run was started with, as a list, or null. |
| `asks` | Only on a scan left waiting for the person's OK: the models it waits for. |
| `kept`, `points`, `triangles` | With `--clean`: the points kept, read and the mesh's triangles (null without one). |

### Exit codes

| Code | |
|---|---|
| 0 | Every scan came out as a part (one of the four statuses with a part, and a STEP), or with `--clean` was cleaned (its cleaned points written). With `--no-wait`: all were queued. |
| 1 | At least one did not. |
| 2 | Nothing could run: a bad option, no scans found, the app not reachable or the engine's note not accepted, an unknown preset or cleanup preset. |
| 130 | Stopped with Ctrl+C (or Ctrl+Break, or the console closing). An app `scan2cad` started is closed, its scans kept to pick up in the app; in an app already running they run on. |

## Adding a scan to a part

```
scan2cad add <job id> <scan> [--units mm|cm|m|in] [--across <mm>] [--shows any] [--no-rebuild] [--no-wait]
```

Another scan of a finished part of the running app, of what the first scan did
not see. It is placed on the first by marker dots both have, or by shape, and
the part measured against it; where it shows otherwise, the part is built again
there, by the app's AI model where one is set up (which may cost money), else by
the built-in route ([`POST /api/jobs/{id}/scans`](http.md)).

| Option | |
|---|---|
| `--units mm\|cm\|m\|in` | The new scan's units, when its file does not say. |
| `--across <mm>` | What calipers read across a flat part turned over, of which both scans saw the rim alone: the new scan lies that far from the first one's side, parallel to it. |
| `--shows any` | The scan may show nothing new: a part that looks the same turned over is then refused, not taken as the side the first scan did not see (`unseen`, the default). |
| `--no-rebuild` | Only measure, and list where the part is otherwise. |
| `--no-wait` | Return once it is queued. |

Exit 0 when it was added, 1 when it was refused (the part is as it was, and the
reason is printed), 2 when nothing could run.

## The queue

```
scan2cad queue
scan2cad queue pause | resume
scan2cad queue at <HH:MM>
scan2cad queue move <job id> up | down | top | bottom | <n>
```

| Command | |
|---|---|
| `queue` | What runs and what waits, in order. |
| `queue pause`, `queue resume` | Hold the queue (the job under way runs on) or let it go. |
| `queue at <HH:MM>` | Hold the queue until the clock next shows that time: "run tonight". |
| `queue move <job id> <to>` | Move a waiting job up, down, to the top or bottom, or to a position (1 is next). |

Each prints the queue after. Exit 0, or 2 with the error.

## The OK to a paid model

```
scan2cad allow <job id> | all [--builtin]
```

A part nobody pressed a button for (from the inbox, or kept in the queue while
the app was closed) is not built with an AI model that costs money until the
person says so. `scan2cad queue` shows which parts wait for it and the model
each would use. The other parts go on past them.

| | |
|---|---|
| `allow <job id>` | Build this part with the model it names. |
| `allow all` | The same for every part that waits. |
| `--builtin` | Use the built-in route instead: no AI model, nothing spent. |

Exit 0, 1 when no such part waits, 2 with the error.

## Pausing a run

```
scan2cad pause <job id>
scan2cad resume <job id>
```

`pause` stops the run under way at its next safe point, its checkpoint kept.
`resume` picks it up (it waits its turn in the queue), or calls off a pause
not yet reached.

## Clean-up

```
scan2cad cleanup [--days <n>] [--with <kinds>] [--without <kinds>] [--dry-run]
```

Moves old parts' working files to the trash, where they are kept for a week.
Of each part that ended more than `<n>` days ago, it takes the kinds the
app's clean-up settings name (by default transcripts, pictures and
checkpoints, after 30 days).

| Option | |
|---|---|
| `--days <n>` | Parts that ended more than this many days ago. |
| `--with <kinds>`, `--without <kinds>` | Kinds to take, or to leave, over the settings: a comma list of `transcripts`, `pictures`, `checkpoints`, `readings` (the 3D view's deviation colours) and `inputs` (the scans as given). |
| `--dry-run` | Say what would go, and move nothing. |

The files made, the job's record and its log stay. With the app not running
it cleans the job folders directly.

## Diagnostics

```
scan2cad diagnostics [<job id>] [--out <file>] [--no-pictures]
```

A bundle for support: the job's record, log and transcript (or the app's
alone), the app's log, versions, hardware and settings, as one zip with no
API key or token in it. It is made by the running app, or, when the app is not
running (or will not start, when support needs it most), from its files.

| Option | |
|---|---|
| `<job id>` | That job's files too. |
| `--out <file>`, `-o` | Where to write it; `scan2cad-diagnostics-<job or app>-<time>.zip` in the current folder by default. |
| `--no-pictures` | Leave the AI model's pictures out. |

## Environment

| Variable | |
|---|---|
| `SCANLOCAL_USER_DATA` | A second copy's profile: its control file is read instead. |
| `SCANLOCAL_CONFIG_DIR`, `SCANLOCAL_JOBS_DIR` | Where `cleanup` and `diagnostics` look when the app is not running. |
| `SCAN2CAD_APP`, `SCAN2CAD_APP_DIR` | The app to start when none is running. The launchers need neither: they run the command with the app's own executable as Node, and it starts itself. From source, set `SCAN2CAD_APP` to Electron and `SCAN2CAD_APP_DIR` to `desktop/`; without them `scan2cad` asks for the app to be started first. |
