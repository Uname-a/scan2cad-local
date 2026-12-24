<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Scan2CAD Local API reference

Scan2CAD Local can be driven from outside its window in four ways. All of
them stay on this computer: every door listens on 127.0.0.1 only and needs
the token the app makes each time it starts.

| Door | For | Reference |
|---|---|---|
| **`scan2cad-mcp`**, an MCP server | The person's own AI agent (Claude Code, Claude Desktop, Codex, any MCP client). It models a scan in the app's model's place, or uses the app as it is: building a part, changing it in words or numbers, reading its report. | [mcp.md](mcp.md) |
| **The HTTP service** | Scripts and programs: the same JSON API the window uses. Jobs, files, the queue, settings, models, printers. | [http.md](http.md) |
| **`scan2cad`**, a command line | Batches and scheduled runs: scans in, parts out, an exit code. Also the queue, pausing, clean-up and diagnostics. | [cli.md](cli.md) |
| **Add-ins** | The Claude Desktop extension (`.mcpb`) and the Fusion add-in. Both are built on the two doors above. | [mcp.md](mcp.md#claude-desktop-extension), [http.md](http.md#fusion-add-in-and-claude-desktop-extension) |

The engine's own tools, the ones an agent calls through `banana`, belong to
Banana Scan. They are documented in Banana Scan's repository
([docs/api](https://github.com/Uname-a/banana-scan/tree/dev/docs/api)), not
here. How the app and the engine fit together is in
[../architecture.md](../architecture.md).

```mermaid
flowchart LR
  AG["Your AI agent<br/>(MCP client)"] -- "MCP, stdio" --> MCP["scan2cad-mcp"]
  CLI["scan2cad<br/>command line"] -- "HTTP + token" --> SVC
  SCR["Your script"] -- "HTTP + token" --> SVC
  FUS["Fusion add-in"] -- "HTTP + token" --> SVC
  MCP -- "HTTP + token" --> SVC["The service<br/>127.0.0.1:8470"]
  UI["The app's window"] -- "HTTP + cookie" --> SVC
  SVC --> ENG["Banana Scan<br/>(the engine)"]
  CF[("control.json<br/>address + token")] -. read by .-> MCP
  CF -. read by .-> CLI
```

## Finding the app

The desktop app writes a **control file** each time it starts and removes it
when it closes. The file holds the service's address and this launch's token,
and only the user who started the app can read it:

```json
{ "url": "http://127.0.0.1:8470/", "token": "…", "pid": 12345, "hidden": false }
```

| System | Where |
|---|---|
| Windows | `%APPDATA%\Scan2CAD Local\control.json` |
| macOS | `~/Library/Application Support/Scan2CAD Local/control.json` |
| Linux | `$XDG_CONFIG_HOME/Scan2CAD Local/control.json` (`~/.config/…` by default) |
| A second copy run with `SCANLOCAL_USER_DATA` | `<that folder>/control.json` |

Read the address from the file each time rather than assuming port 8470: if
another program holds 8470 the service takes any free port. `scan2cad` and
`scan2cad-mcp` both read this file. When they find no app running they start
it themselves, without a window (`--hidden`), and close it again when their
work is done.

The service can also run without the desktop shell (`node server/src/main.js`,
for a headless machine). It then prints an address with the token in it
(`http://127.0.0.1:8470/?t=…`) and writes no control file.

## Authentication

Every `/api/` request must carry this launch's token. There are two ways:

- **The `x-scan2cad-token` header.** Use this from scripts and programs.
- **The cookie `s2c_token_<port>`.** This is how the app's window carries it.
  Opening any page (not an `/api/` path) with `?t=<token>` answers
  `303 See Other`, sets the cookie (HttpOnly, SameSite=Strict) and drops the
  token from the address.

The token changes at every launch. A request with a wrong or old token gets
`401` with `"code": "token"`. To choose the token yourself, set
`SCANLOCAL_API_TOKEN` before starting the app. An installed app takes it only
when started with `--devtools` (or `SCANLOCAL_DEVTOOLS=1`), so a short fixed
token cannot be planted in a client's environment. Running from source,
`SCANLOCAL_API_TOKEN=none` leaves the API open, for development only.

The service also refuses some requests whatever token they carry:

| Refused | Answer |
|---|---|
| A `Host` header that is not `127.0.0.1`, `localhost` or `[::1]` (a DNS-rebinding guard) | `421` |
| A request that changes something (not GET or HEAD) whose `Origin` is not the service's own, port included | `403` |
| An `/api/` request the browser marks as cross-site (`Sec-Fetch-Site` other than `same-origin` or `none`) | `403` |
| A JSON body not sent as `Content-Type: application/json` | `415` |

A request from a script or `curl` sends neither `Origin` nor `Sec-Fetch-Site`,
so only the token applies to it.

## A first call

PowerShell:

```powershell
$c = Get-Content "$env:APPDATA\Scan2CAD Local\control.json" | ConvertFrom-Json
$h = @{ 'x-scan2cad-token' = $c.token }
Invoke-RestMethod "$($c.url)api/state" -Headers $h | Select-Object version, engine, queue
```

Node (22 or later):

```js
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const file = path.join(process.env.APPDATA ?? path.join(os.homedir(), '.config'), 'Scan2CAD Local', 'control.json')
const { url, token } = JSON.parse(fs.readFileSync(file, 'utf8'))
const api = async (p, init = {}) => {
  const r = await fetch(new URL(p, url), { ...init, headers: { 'x-scan2cad-token': token, 'content-type': 'application/json', ...init.headers } })
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? r.status)
  return r.headers.get('content-type')?.includes('json') ? r.json() : Buffer.from(await r.arrayBuffer())
}

// A scan to a part: create the job, send its file, start it, wait for it.
const job = await api('/api/jobs', { method: 'POST', body: JSON.stringify({ name: 'bracket.stl', tolerance: 0.1 }) })
await api(`/api/jobs/${job.id}/files/bracket.stl`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: fs.readFileSync('bracket.stl') })
await api(`/api/jobs/${job.id}/start`, { method: 'POST' })
let s
do {
  await new Promise((r) => setTimeout(r, 3000))
  s = await api(`/api/jobs/${job.id}`)
} while (!['done', 'target_reached', 'not_done', 'changed', 'failed', 'cancelled', 'waiting', 'interrupted', 'paused'].includes(s.job.status))
console.log(s.job.status, s.result?.review?.withinT, s.files.map((f) => f.name))
```

For a scan over a few hundred megabytes, stream the file instead of reading it
whole: `scan2cad` does that with `fs.createReadStream` (see `putFile` in
`server/bin/scan2cad.mjs`).

Before the first job the person must open the app once and accept the
engine's note ("I understand — start the engine"). Until then
`/api/state` says `settings.engine.consent: false`, `POST /api/sample` answers
`409`, and `scan2cad` and `scan2cad-mcp` refuse to start a job.

## Conventions

- **JSON in, JSON out.** Bodies are JSON (`application/json`), 1 MB at most
  (8 MB for an agent's call). An empty body counts as `{}`. Answers are JSON
  unless the route sends a file. Every answer is `Cache-Control: no-store`.
- **Errors** are `{ "error": "…" }`, written to be shown to a person as they
  are. Some carry `code` as well: `token` (401), `again` (a sliced print that
  must be sliced again), `ended` or `busy` (live tries).
- **Lengths are millimetres** and angles degrees, whatever units the scan file
  was written in. Points are `[x, y, z]` in the part's axes as its last run left
  them, unless a route says otherwise.
- **Job ids** look like `20261127-143005-a1b2c3`: the time the job was made
  (UTC) and six hex digits.
- **Downloads** carry `Content-Disposition: attachment` with the file's name
  in UTF-8 (RFC 6266 `filename*`) and a plain-letters copy. Files a job made
  are served sandboxed (`Content-Security-Policy: sandbox`), except pictures
  and PDFs.

### Status codes

| Code | Meaning |
|---|---|
| 200 | Done. |
| 303 | A page opened with `?t=`: the token moved into a cookie. |
| 400 | The request is wrong: a missing or bad field, a bad `%`-escape, an action the job's state does not allow. The error says which. |
| 401 | No token, or not this launch's (`code: "token"`). |
| 403 | A cross-origin request. |
| 404 | No such job, file, route (`Unknown API`), or a result not made yet. |
| 409 | Busy: a part is being built, the engine is held, the job is not waiting for an agent, the engine's note not yet accepted. |
| 413 | A body or upload over its limit. |
| 415 | A JSON body sent as another type, or an upload that is not a scan file. |
| 421 | A foreign `Host`. |
| 422 | A calibration scan that could not be read. |
| 500 | Something failed in the app. The error says what. |

## Jobs: statuses and stages

A job is one part. It has a folder of its own under the jobs folder
(`Documents/Scan2CAD/jobs/<id>/` in the desktop app) and runs in a queue, one
at a time, because the engine has one page.

```mermaid
stateDiagram-v2
  [*] --> draft: POST /api/jobs
  draft --> queued: POST …/start
  queued --> running
  running --> waiting: axes to check
  waiting --> queued: POST …/axes
  running --> done: met
  running --> target_reached
  running --> not_done
  running --> failed
  running --> paused: POST …/pause
  paused --> queued: POST …/resume
  running --> interrupted: the app stopped
  interrupted --> queued: POST …/resume
  queued --> cancelled: POST …/cancel
  running --> cancelled: POST …/cancel
  running --> byhand: route "hand", the scan prepared
  byhand --> queued: Studio's keep, or POST …/start
  done --> changed: a change made
  not_done --> changed
  target_reached --> changed
```

| Status | Meaning | Ends a wait? |
|---|---|---|
| `draft` | Made, its files still coming. | |
| `queued` | Waiting its turn. | |
| `running` | Being built, or a change being made. | |
| `waiting` | Stopped after alignment for the person to check the axes (`checkAxes`). | yes |
| `byhand` | The scan is prepared and waits for a person to model it in Studio (`route: "hand"`). | yes |
| `done` | Built, and the plan's verdict says met. | yes |
| `target_reached` | Built, within its tolerance target. | yes |
| `not_done` | Built, the target not reached: the best solid, with what is open. | yes |
| `changed` | A finished part changed afterwards, by hand or in words. | yes |
| `failed` | Not built. `job.error` says why. | yes |
| `cancelled` | Cancelled. | yes |
| `paused` | Paused at a safe point, its checkpoint kept. | yes |
| `interrupted` | Cut short when the app stopped; can be picked up from its checkpoint. | yes |

`done`, `target_reached`, `not_done` and `changed` are the four that have a
part. A run moves through these **stages** (`job.stage`): `ingest`, `engine`,
`open` (with `merge` for pieces, `wrap` for a point cloud), `inspect`,
`repair`, `align`, `axes` (when waiting), `model`, `review`, `export`,
`verify`, `report`. A change to a finished part goes through `edit` (or
`model`, for a change in words), then `review`, `export`, `verify` and
`report` again.

### A job's folder

| Path | What |
|---|---|
| `job.json` | The job's record (what `GET /api/jobs/{id}` summarises). |
| `log.jsonl` | Its log, one `{ t, msg, … }` per line. |
| `input/` | The scan files as sent. The engine's working files go in `input/banana-scan-work/`. |
| `out/` | What the part is: `<name>.step`, `<name>.stl`, `<name>.3mf`, `<name>_REPORT.md`, the inspection PDF, pictures, the deviation map, `<name>.bananascan` (the project), `<name>_freecad.FCMacro` and `<name>_fusion.py`, and more as Settings ask. `<name>` follows Settings → export naming (`{name}` by default). |
| `result.json` | The run's result (below). |
| `model.json` | The feature tree, for `GET …/model`. |
| `agent/transcript.jsonl` | What was sent to the AI model, and the pictures it saw. |
| `photos/` | The person's photos of the part, with nothing in them but the picture. |
| `checkpoint.json`, `checkpoint.bananascan` | Where a paused or interrupted run picks up. |
| `review.json`, `qa.json`, `inspect.json`, `align.json`, `sections.json`, `regions.json`, `provenance.json`, `angles.json`, `*.ply` | Readings behind the report and the 3D view. |

### The result

`result.json` (and `result` in `GET /api/jobs/{id}`) is written as the run
goes and finished at its end. It is wide, and grows with the app; the fields
a script most often wants:

| Field | What |
|---|---|
| `status` | The verdict, as the job's status. |
| `route` | How it was modelled: `agent` (the app's AI model or your own agent), `profile` (the built-in route), `hand` (by a person in Studio, the steps in `hand.did`), `agent+profile` (the model left no closed solid and the built-in route built one), or `inspect` (a part checked against a reference, not modelled). |
| `tolerance.T` | The tolerance held to, ± mm. |
| `review.withinT` | The share of the scan within ±T of the part, %. |
| `bands` | The deviation in bands, for the report. |
| `warnings` | What to know, in sentences. |
| `started`, `finished` | ISO times. |
| `clock` | Where the run's seconds went: `stages` (seconds in each stage, in the order entered), `engine` (the app's own calls to the engine: `seconds`, `calls`, and `tools` by name) and, with an AI model, `modelling` (`thinking`: its answers waited for; `tools`: its tool calls, with `calls` and `byTool`). A change to a finished part keeps the run's. |
| `agent.finish` | What the model said at `finish`: summary, inferred regions, choices, assumptions, what is open. |
| `edits` | Changes made to the finished part. |
| `step`, `stl`, `threeMf` | The files exported and their checks. |
| `scanChecks`, `scanAdvice`, `qa` | What the scan check found. |
| `scanAgain` | The places where the scan, not the model, is what wants: `{ places: [{ why: "missing", "thin" or "noisy", at, box, area (mm², null for a noisy face), side ("top", … or ""), inside (a hole or a pocket), dir (from the place to an eye that sees it) }], more }`, in the run's axes. A place of `review.places` that is one of them has `scan` with the same word. |
| `units`, `calibration`, `axes`, `frame`, `hints` | How the scan was read and placed. |

## Environment

| Variable | Read by | What |
|---|---|---|
| `SCANLOCAL_PORT` | service | The service's port (8470). A free one is taken if it is held. |
| `SCANLOCAL_ENGINE_PORT` | service | The engine's agent server (7417). |
| `SCANLOCAL_ENGINE_GRAPHICS=software` | service, desktop | The engine page draws in software, over Settings › Engine › Engine graphics (`engine.graphics`: `auto`, `card` or `software`). The service's own browser is started so, as it was before 14 December 2026; the desktop app turns off the graphics card as it starts. Otherwise on the graphics card. |
| `SCANLOCAL_ENGINE_TURBOFAN=off` | service | The browser the service starts for the engine runs its scripts without the compiler's top tier (`--js-flags=--no-turbofan`): for a Chrome in which the engine's page freezes again and again, seen in 159. The engine's calculations take longer. Taken as that browser starts, or the desktop app's own engine window is made. Without it, the service does the same by itself once the page has frozen, until it is started again. |
| `SCANLOCAL_API_TOKEN` | service | This launch's token (installed app: only with `--devtools`). `none`: no token, from source only. |
| `SCANLOCAL_USER_DATA` | desktop, `scan2cad`, `scan2cad-mcp` | A separate profile: its own control file, settings and single-instance lock. |
| `SCANLOCAL_JOBS_DIR`, `SCANLOCAL_INBOX_DIR`, `SCANLOCAL_CONFIG_DIR`, `SCANLOCAL_DATA_DIR`, `SCANLOCAL_MODELS_DIR` | service | Where jobs, the inbox, settings and keys, data and downloaded models live. |
| `SCANLOCAL_ENGINE_DIR`, `SCANLOCAL_ROOT` | service, desktop | Another engine checkout (its `dist/` and `mcp/` built), another folder of the app's own files. The desktop app keeps these, `SCANLOCAL_DATA_DIR` and `SCANLOCAL_LLAMA_DIR` only when run from the sources; installed, it always uses its own. |
| `SCANLOCAL_LLAMA_DIR` | service, desktop | Another folder of the built-in model runner (`llama-server`); left out, the checkout's `vendor/llama/<platform>`. From the sources only, as above. |
| `SCANLOCAL_DEVTOOLS=1` | desktop | Reload and developer tools in an installed app (as `--devtools`). |
| `SCAN2CAD_MCP_ANSWER_MS` | `scan2cad-mcp` | How long a tool call waits before answering "still working" (45000). |
| `SCAN2CAD_APP`, `SCAN2CAD_APP_DIR` | `scan2cad`, `scan2cad-mcp` | The app to start when none is running, from source (Electron, and the `desktop/` folder). The installed launchers run as the app's own executable and need neither. |
| `SCAN2CAD_OUT`, `SCAN2CAD_JOB`, `SCAN2CAD_STATUS`, `SCAN2CAD_NAME` | your program | Given to the program File → Run a program when a part finishes… runs. Only that menu sets the program: no request can. |

## Keeping this reference true

`server/test/apidoc.test.js` checks these pages against the code: every
`/api/` route in `server/src/service.js`, every tool `scan2cad-mcp` lists and
each of its inputs, and every option of `scan2cad`. Add a route, tool, input
or option and the test names what these pages are missing.
