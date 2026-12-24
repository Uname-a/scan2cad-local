<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# How Scan2CAD Local and Banana Scan fit together

Scan2CAD Local is the app: the window, the job queue, the pipeline, the AI
model's loop, the installers. **Banana Scan** is the engine: the program that
opens the scan, repairs and aligns it, fits features, builds the solid and
exports STEP and STL. Banana Scan is free software (AGPL v3) in its own
repository, [Uname-a/banana-scan](https://github.com/Uname-a/banana-scan),
a fork of CNC Kitchen's ScanRuler. This app never contains its code: it starts
Banana Scan as a separate program and talks to it only through Banana Scan's
own public protocol.

This page is about that boundary: what runs where, how the two talk, how a
job crosses between them, and how the engine's version reaches an installer.
The diagrams draw on GitHub; the file and line names are where to look in
the code.

## The parts and how they talk

```mermaid
flowchart TB
  UI["The window<br/>server/public"]
  OUT["Outside agent<br/>Claude Code, Claude Desktop, Codex"]

  subgraph APP["Scan2CAD Local (AGPL-3.0, or a commercial licence)"]
    SHELL["Desktop shell<br/>desktop/main.cjs"]
    SVC["The service<br/>service.js · 127.0.0.1:8470"]
    S2CMCP["scan2cad-mcp<br/>bin/scan2cad-mcp.mjs"]
    PIPE["Pipeline and job queue<br/>pipeline.js · jobs.js"]
    AGENT["The AI model's loop<br/>agent.js"]
    ENG["Engine client<br/>engine.js"]
  end

  subgraph AI["AI model (optional)"]
    CLOUD["Cloud provider"]
    LOCAL["On this computer<br/>llama-server · Ollama · LM Studio"]
  end

  subgraph BS["Banana Scan (AGPL) · engine/"]
    MCPSRV["banana-scan-mcp<br/>engine/mcp · 127.0.0.1:7417"]
    PAGE["Banana Scan page<br/>engine/dist"]
  end

  UI -- "HTTP + events, launch token" --> SVC
  OUT -- "MCP, stdio" --> S2CMCP
  S2CMCP -- "HTTP, launch token" --> SVC
  SHELL -- "runs it" --> SVC
  SVC --> PIPE
  PIPE --> AGENT
  PIPE --> ENG
  AGENT --> ENG
  AGENT -- "HTTPS / local HTTP" --> CLOUD
  AGENT --> LOCAL
  ENG -- "MCP, stdio<br/>child process" --> MCPSRV
  MCPSRV -- "HTTP, then WebSocket<br/>pairing token" --- PAGE
  SHELL -. "hosts the page<br/>in a hidden window" .-> PAGE
```

| Piece | What it is | Where |
|---|---|---|
| **The service** | A Node server on 127.0.0.1 only. Job queue, pipeline, the AI model's loop, the API the window and scripts call. Each launch makes a token; the window carries it as a cookie, scripts send `x-scan2cad-token`. | `server/src/service.js`, `main.js` |
| **The desktop shell** | Electron. Runs the service inside its own main process (`startService`), shows the window, and hosts the Banana Scan page in a hidden window of its own, and the graphics card's page in another. Writes `control.json` (the service's address and token) for the command line and `scan2cad-mcp`. | `desktop/main.cjs`, `engine-window.cjs`, `card-window.cjs` |
| **Studio** | A finished part worked on by hand in a window of its own, a page apart from the main window's: it takes nothing from `app/`, `tools/` or `clean/`. The service keeps the session: one part at a time, the engine held for it, one tool call at a time, the result queued as a change. The plan: `STUDIO.md`; the routes (`/api/jobs/{id}/studio…`): `docs/api/http.md`. | `server/public/studio.html`, `server/public/studio/`, `server/src/studio.js` |
| **The engine client** | The service's one door to Banana Scan. An MCP client that starts `banana-scan-mcp` as a child process over stdio, makes sure a page is paired, and turns every engine tool call into a result or an `EngineError`. Every pipeline stage and the AI model go through `call()`. | `server/src/engine.js` |
| **banana-scan-mcp** | Banana Scan's own agent server, unchanged. It serves the built page (`--serve engine/dist`) and listens for it on a WebSocket, and offers the page's commands as MCP tools. | `engine/mcp` |
| **The Banana Scan page** | Where the scan work happens: Banana Scan is a web app (WebGL, workers, WebAssembly CAD kernel). In the desktop app it runs in an offscreen window; with the service run on its own, in a Chrome or Edge the service starts headless and drives over a pipe. | `engine/dist`; `desktop/engine-window.cjs`, `server/src/browser.js` |
| **The graphics card's page** | Where a cleanup's neighbour searches run on the card (GPU.md GP15), and a large cloud's winding number as it is closed (GP17): a page of the service's own, WebGPU only, opened at the first search that wants it. The task's worker asks and waits (`card.js`), the service's thread hands the search to the page and its answers back (`cardhost.js`). | `server/src/cloud/cardpage.js`; `desktop/card-window.cjs`, `server/src/browser.js` |
| **The AI model** | Optional. A cloud provider (OpenAI-compatible or Anthropic's API), or a model on this computer: the built-in `llama-server`, Ollama or LM Studio. Without one, the built-in route models prismatic parts from profiles. | `server/src/llm.js`, `providers.js`, `localModels.js`, `profile.js` |
| **scan2cad-mcp** | The app as an MCP server, for the person's own agent to model a scan in the app's model's place. It finds the running app through `control.json` (or starts it hidden) and calls the service. The agent gets the same brief and the same four tools as the app's model. | `server/bin/scan2cad-mcp.mjs`, `server/src/external.js`, `mcpb.js` |

### Ports, tokens and folders

| What | Default | Set by | Notes |
|---|---|---|---|
| Service | `127.0.0.1:8470` | `SCANLOCAL_PORT` | Refuses a foreign Host or Origin; token per launch (`SCANLOCAL_API_TOKEN` to choose it; in an installed app only with `--devtools`). |
| Engine's agent server | `127.0.0.1:7417` | `SCANLOCAL_ENGINE_PORT` | Its own token, new at each launch, and config folder (`<config>/mcp`), so it never meets a Banana Scan server an editor or Claude runs on 7317. A free port is taken if 7417 is held. |
| Chrome's DevTools | a pipe | — | Only when the service runs alone, to drive the Chrome it starts; never a debug port, which any program on the computer could use (`browser.js`, AUDIT S7). |
| Engine's files | the jobs folder | `--out` | `banana-scan-mcp` writes exports into `jobs/`; the AI model's file paths are held to its own job's folder (`agent.js`). |
| Engine's environment | path, temp, home, locale, display | `engineEnv` in `engine.js` | No API key from the service's environment reaches the engine (AUDIT S8). |

## Pairing the page

Banana Scan's page connects to its agent server only after the person has
accepted its warning that what an agent reads goes to the agent's model. The
app asks the same question once, in its own window ("I understand — start the
engine", `settings.engine.consent`), and only then accepts the page's warning
for it.

```mermaid
sequenceDiagram
  autonumber
  participant P as Pipeline (service)
  participant E as Engine client (engine.js)
  participant M as banana-scan-mcp
  participant H as Page host<br/>(hidden window or Chrome)
  participant B as Banana Scan page

  P->>E: call(tool) (first call of a job)
  E->>M: start it (a child process, over stdio)
  E->>H: open the pairing link (the port and token in its address)
  H->>B: load the page from banana-scan-mcp
  B->>M: WebSocket, with the pairing token
  E->>H: accept the agent warning (agreed in the app)
  M-->>E: bananascan_status: connected
  E->>M: tools/call (MCP)
  M->>B: the command, over the WebSocket
  B-->>M: the answer (JSON, pictures)
  M-->>E: the tool's result
  Note over E,B: A page lost mid-run is paired again and the call retried.<br/>A call still running at 40 s answers { queued, job }: the client waits on it.
```

The pairing link is `http://127.0.0.1:7417/#agent=7417:<token>`
(`Engine.pairingLink`). The token is made at each start and given to the
agent server in its environment (`BANANA_SCAN_MCP_TOKEN`), never on its
command line.

## A job, from scan to STEP

The pipeline (`server/src/pipeline.js`) runs one job at a time, because the
engine has one page. Each stage is a handful of Banana Scan tool calls; the
modelling stage is either the built-in route or the AI model's loop.

```mermaid
flowchart TD
  A["Scan dropped, or from the inbox,<br/>the command line or scan2cad-mcp"] --> B["ingest<br/>files into the job's input folder"]
  B --> C["engine: start and pair"]
  C --> D["open<br/>scan_open (merge: mesh_merge_*,<br/>point cloud: mesh_wrap)"]
  D --> E["inspect<br/>scan_qa, mesh_inspect"]
  E --> F["repair<br/>marker dots, specks, small holes, smoothing:<br/>mesh_delete_marked, mesh_fill_holes,<br/>mesh_remove_islands, mesh_smooth, mesh_offset"]
  F --> G["align<br/>align_auto, align_datum,<br/>mesh_cut, mesh_reduce, mesh_densify"]
  G --> W{"Axes to check?"}
  W -- yes --> WAIT["waits for the person<br/>(the window's axes check)"] --> H
  W -- no --> H{"Who models?"}
  H -- "AI model" --> I["agent.js loop<br/>banana · banana_batch · banana_tools · finish<br/>(any engine tool but six reserved ones)"]
  H -- "outside agent" --> X["scan2cad-mcp session<br/>(same brief, same four tools)"]
  H -- "no model" --> J["built-in route (profile.js)<br/>section_cut, reverse_feature_add…"]
  I --> R["review<br/>reverse_body_review"]
  X --> R
  J --> R
  R --> S["export<br/>reverse_export_step, reverse_export_stl, project_save"]
  S --> T["verify<br/>export_cloud, deviation_export,<br/>reverse_body_compare (the app's own checks on the STL)"]
  T --> U["report<br/>STEP, STL, 3MF, report,<br/>pictures (view_render), deviation map"]
```

What lives on each side of a job:

| In Scan2CAD Local | In Banana Scan |
|---|---|
| The queue, the checkpoint a cancelled or interrupted run picks up from, the job's record and folder | The open scan and its project (`.bananascan`), the undo history |
| Choosing the tolerance, the scan checks, marker-dot and bore-end detection on exported points | Every edit to the mesh, every fit, the solid, the CAD kernel |
| The AI model's brief and its fence (a turn budget, a spend limit, files kept to the job, six tools reserved) | The tools the model calls, and their guides (`guide_read`) |
| The STL's own check, the deviation map's colours, provenance, standard sizes, the report and inspection PDF | The numbers those are made from: the deviation readings, the exported STEP and STL |

## The engine's version, from pin to installer

The app is built and tested against one Banana Scan commit, and ships exactly
that commit's source beside it.

```mermaid
flowchart TB
  P["engine.json<br/>repository + commit"] --> S["scripts/setup.ps1 / setup.sh<br/>git clone, check out the pinned commit,<br/>npm ci, vite build"]
  S --> E["engine/<br/>dist (the page)<br/>mcp (the agent server)"]
  E --> B["electron-builder<br/>extraResources: engine/dist, engine/mcp"]
  B --> AP["desktop/build/after-pack.cjs<br/>refuses an engine/ at another commit<br/>or with uncommitted changes"]
  AP --> Z["resources/engine-source.zip<br/>+ ENGINE-SOURCE.txt + licence<br/>(git archive of that commit)<br/>resources/app-source.zip<br/>+ APP-SOURCE.txt (the app's own)"]
  Z --> I["Installer<br/>(Windows NSIS, AppImage, .deb)"]
```

Moving to a newer Banana Scan is deliberate: change the commit in
`engine.json`, run the setup script, run a job or two (the reference bench in
`server/bench` is the fair test), and rebuild. Changes to Banana Scan itself
are made in its own repository, by pull request, and reach the app only when
the pin moves.

## The licence boundary

Banana Scan is AGPL v3, and mostly another author's code. Scan2CAD Local is
AGPL v3 too (`LICENSE`), and its own code is also sold under commercial
licences (`COMMERCIAL.md`), which cannot cover the engine. So a copy of the
app under a commercial licence still runs an AGPL engine, and the two stay
separate programs:

- **Separate processes.** The app starts `banana-scan-mcp` as a child process
  and the page in a browser window. Nothing of Banana Scan is imported into
  the app's code.
- **Public protocols only.** MCP over stdio to the agent server, and the
  page's own WebSocket pairing. These are the same interfaces any agent uses
  with Banana Scan.
- **No copied code or guide text** in `server/`, `desktop/` or `scripts/`.
  The AI model reads Banana Scan's guides from the engine (`guide_read`), at
  run time.
- **Source with every installer**: `engine-source.zip` for the exact commit,
  its licence, and the notices (`NOTICE.md`, `resources/THIRD-PARTY-NOTICES.txt`).
  The app's own source goes beside it, in a zip of its own
  (`app-source.zip`, `APP-SOURCE.txt`): the two are never packed together.
- **Nothing locks the engine.** Licence or integrity checks for clients
  (`docs/licensing-plan.md`) must never cover `resources/engine`: clients stay
  free to replace it.

## Where to change what

| To change… | Look in |
|---|---|
| How the engine is started, its port, token or environment | `server/src/engine.js`, `config.js` |
| Where the page runs | `desktop/engine-window.cjs` (desktop), `server/src/browser.js` (service alone) |
| What a cleanup's searches do on the graphics card | `server/src/cloud/card.js` (the worker's side), `cardwind.js` (the closed skin's), `cardhost.js`, `cardpage.js` (the kernels) |
| A stage of the pipeline, or which tools it calls | `server/src/pipeline.js` and the module named in the diagram |
| What the AI model may call, its brief, budget and fence | `server/src/agent.js` |
| The built-in route | `server/src/profile.js`, `scanholes.js`, `pockets.js`, `freeform.js` |
| The window: the tools over the 3D view, the rest of it, what they share | `server/public/tools/`, `server/public/app/`, `app/core.js` (`app.js` starts it) |
| Studio: its page, its ribbon's tools, its session with the engine | `server/public/studio/` (`main.js` starts it, `commands.js` is the ribbon's list), `server/src/studio.js` |
| The cleanup page's hand tools, the mesh's triangles | `server/public/clean/` (`workspace.js`, `strip.js`), `server/src/cloud/select.js`, `triangles.js` |
| What every page shares: the icons, the view cube, the keys | `server/public/icons.js`, `viewcube.js`, `keys.js` |
| Slicing a part, the printers it is sent to | `server/src/slicing.js`, `printers.js`, `server/public/printers.js` |
| Outside agents (Claude Code, Claude Desktop) | `server/bin/scan2cad-mcp.mjs`, `server/src/external.js`, `mcpb.js` |
| The engine's version | `engine.json`, then `scripts/setup.ps1` |
| What an engine tool does | Banana Scan's own repository, not this one |
