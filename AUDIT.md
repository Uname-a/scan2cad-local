<!-- SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary -->
# Scan2CAD Local: audit and to-do list

Audit of 17 November 2026, at commit `1e4722e` on `dev` (version 0.3.0). Four commits landed on `dev` while it was made (sections with a DXF, RAM speed on Linux and macOS, mouse styles and view keys): they are not covered, and line numbers in `server/public/viewer.js`, `FEATURES.md` and `server/src/hardware.js` may have moved.

**What was looked at:** all of `server/src`, `server/bin`, `server/public` (the UI), `desktop/` (the Electron shell, the installer scripts), `scripts/`, the CI workflows, and the file handling of the engine's agent server (`engine/mcp/src/mcp.js`).

**What was run:** the service's tests (183 of 183 pass), `npm audit` on `server`, `desktop` and `engine/mcp` (0 known vulnerabilities in each), a scan of the tracked files and the git history for committed keys (none: the one match is a made-up key in `server/test/vault.test.js`), and a script that checks seven of the findings below without changing anything.

**What was not done:** the app was not driven live (no engine, no model run, no click-through of the UI), Banana Scan itself and the vendored three.js were not reviewed, and nothing was fixed: this is the list.

How sure each item is:
- **verified**: run and seen.
- **read**: followed in the code, not run.
- **to check**: likely, and needs a test I could not make here.

Priorities: **P1** loses data or money or is a security hole to close before clients get it, **P2** soon, **P3** when convenient.

---

## A. Fix first: bugs

- [x] **A1 · P1 · Removing a model accepts `..` as its id.** `server/src/localModels.js:536-541`. The check `/^[\w.-]+$/` passes `..` and `.`, so `POST /api/local/remove {"id":".."}` removes the folder *above* the models folder, whole, and `"."` removes every model. Installed, that folder is `%LOCALAPPDATA%\Scan2CAD Local`; run from source (`npm start`) it is the data folder, with the jobs and settings in it. The request needs the launch token, so nothing outside reaches it, but it is one wrong request away. Fix: accept only an id that is a direct child of the models folder (resolve it, compare `path.dirname`), never `.` or `..`. *Verified that the check accepts both; the removal itself was not run.* **Fixed 17 Nov:** the id must name a folder directly in the models folder, never `.`, `..` or a path (`server/test/safety.test.js`).
- [x] **A2 · P1 · A damaged `settings.json` is replaced by the defaults, without a word or a copy.** `server/src/settings.js:90-96`, saved over at `:84-87`. Every API key and choice is lost. Fix: on a parse error, rename the file to `settings.damaged-<date>.json`, log it, and say so in Settings. *Verified.* **Fixed 17 Nov:** a file that is not settings is moved to `settings.damaged-<time>.json`, logged, and the page says where it is; a file that is there but cannot be read stops the start rather than being overwritten.
- [x] **A3 · P1 · `job.json` is written in place.** `server/src/jobs.js:106-108`. A crash or power cut mid-write leaves half a file, and on the next start `#loadAll` (`:61-89`) passes the folder over as "not a job": the job disappears from the list, its files left behind. The same holds for `result.json` and `checkpoint.json` (`server/src/pipeline.js:62`, `:425`), which is what "pick up after a crash" depends on. Fix: write to a temp file and rename, as `settings.js:136-141` does. *Read.* **Fixed 17 Nov:** `server/src/atomic.js` writes to a temporary file and renames it; used for `job.json`, every JSON a run writes, the checkpoint and its project, and settings.
- [x] **A4 · P1 · Ollama: two sizes of one model share a name, and the wrong one runs.** `server/src/localModels.js:685` drops the tag: `qwen3:14b` and `qwen3:8b` both become `qwen3-s2c32k`. The second is found "already made" and runs the first's weights, silently. Fix: keep the tag (`qwen3-14b-s2c32k`). *Verified.* **Fixed 17 Nov:** the variant keeps the whole name (`qwen3-14b-s2c32k`); `ollamaAlias` in `localModels.js`.
- [x] **A5 · P2 · Ollama: the app's own context variants are listed as models.** `server/src/localModels.js:625`: the filter `/-s2cd+k(:latest)?$/` lacks the backslash (`\d+`) and the `-cpu` ending, so it never matches. *Verified.* **Fixed 17 Nov** with A4: `isOllamaAlias` matches `-s2c<n>k`, `-cpu` and `:latest`.
- [x] **A6 · P1 · The spend limit never applies with Anthropic direct, though the app says it does.** `server/src/llm.js:228` returns `cost: null` for every Anthropic call, so the limit is skipped (`server/src/agent.js:340`). Settings (`server/public/index.html:251`), `README.md:278` and `FEATURES.md:137` all say "OpenRouter, Anthropic". Fix: price the usage from a table per model (or the provider's model list), or correct the three texts. Until then a direct Anthropic run is bounded by the 70 turns alone. *Read.* **Fixed 17 Nov:** Anthropic calls are priced from its list prices (`ANTHROPIC_PRICES` in `llm.js`, as of 3 November 2026: input, output, cache reads and writes); a model not in the table still says the limit cannot apply. README and FEATURES say how each provider is priced. The table needs keeping up when Anthropic changes prices.
- [x] **A7 · P2 · Every local-model run carries a false warning:** "The spend limit ($5.00 a run) could not apply: this provider does not say what a call costs." `server/src/pipeline.js:550-558`. A model on this computer costs nothing: count it as $0, known. *Verified.* **Fixed 17 Nov:** a model on this computer counts $0, known.
- [x] **A8 · P1 · Delete on a running job cancels it, then fails without a word.** `server/src/jobs.js:330-332` cancels before it refuses; the service answers 500 (`server/src/service.js:378-381`); the page's handler has no catch (`server/public/app.js:1115-1123`). The Delete and Run again buttons stay on screen when a job starts under an open detail, since `renderDetailHead` (`app.js:1413-1420`) does not hide them. Fix: refuse before cancelling, answer 409, hide the buttons, show the message. **Fixed 17 Nov:** refused before anything is cancelled, 409, the message shown; Run again and Delete hidden while a job runs. Checked in the app.
- [x] **A9 · P2 · Live updates write into the wrong job's detail.** `server/public/app.js:1396-1398`: `detail.job = msg.job` runs when `selected` is already the new job (`submitFiles`, `:1072`) but `detail` is still the last job's, or null. The new job's header is shown over the old job's results until the upload ends, or the handler throws. Fix: only when `detail?.job?.id === msg.job.id`. **Fixed 17 Nov:** only when the detail on screen is that job.
- [ ] **A10 · P2 · A model download that finished but was not renamed can never finish.** `server/src/localModels.js:331-338`: a `.part` already at full size asks for `Range: bytes=<size>-`, gets 416, and fails on every retry until the file is deleted by hand. Fix: when the part is at or past the size, check its hash and rename it, or drop it.
- [x] **A11 · P1 · The inbox takes any `.txt` for a scan.** `server/src/meshprep.js:12` lists `txt` (and `pcd`) as point clouds, so a `README.txt` saved into the inbox becomes a job, fails, and is moved to `processed/`. An inbox pointed at Downloads moves every text file there. Also: a processed file overwrites an earlier one of the same name (`server/src/inbox.js:88`), and when copying fails (disk full) a new draft job is made every 2 seconds (`inbox.js:82-96`). Fix: look inside a `.txt` before taking it, number a name already in `processed/`, and set a file aside after one failure. **Fixed 17 Nov:** a `.txt` is taken only when it holds lines of numbers (`isPointText`); a name already in `processed/` gets " (2)"; a group that cannot be copied is set aside until it changes, its draft job removed.
- [ ] **A12 · P2 · To check: OpenAI direct with its newer models.** `server/src/llm.js:74` sends `max_tokens`; OpenAI's reasoning models on chat completions take `max_completion_tokens` and refuse the other. Only OpenRouter was tested with a real model. Test with an OpenAI key, and send the right field for `api.openai.com`. The Effort setting also reaches Anthropic only (`llm.js:191`).
- [x] **A13 · P1 · A model call has no time limit.** `server/src/llm.js:84`: the request carries only the cancel signal, so a stalled connection holds the job, and an overnight batch, forever. Fix: `AbortSignal.any([signal, AbortSignal.timeout(10 minutes)])`, retried like a 5xx. Also: retries ignore `Retry-After`, and any `TypeError` counts as a network error (`llm.js:263`), so a bug is retried five times. **Fixed 17 Nov:** 15 minutes a call (an hour for a model on this computer), then tried again; `Retry-After` is followed (at most 2 minutes); only a network `TypeError` is retried.
- [x] **A14 · P1 · Run again and Cancel act at one click.** Run again (`server/public/app.js:1114`) deletes the part's STEP, STL and report (`clearRun`, `server/src/pipeline.js:571`) and spends again. Cancel (`app.js:1113`) throws away up to 70 paid turns, and the checkpoint goes with it (`pipeline.js:403-405`), so a cancelled run cannot be picked up. Fix: ask first when there is a result or a run under way; keep the checkpoint on cancel and offer "Pick up where it stopped". **Fixed 17 Nov:** Run again asks when the part has files, Cancel when turns were paid for; a cancelled run keeps its checkpoint and offers "Pick up where it stopped". Checked in the app: cancelled, picked up, modelled on.
- [ ] **A15 · P2 · Closing the window quits the app in the middle of a run, without asking.** `desktop/main.cjs:168-171`. The checkpoint saves the work, but it surprises. Ask, or keep running in the tray (F11).
- [ ] **A16 · P2 · Command line.** `server/bin/scan2cad.mjs`: `interrupted` is missing from `DONE` (`:23`), so it waits forever on a job the app's restart cut short; Ctrl+C leaves an app started hidden running (the quit is in `finally`, `:255`, which an interrupt skips); each scan is read whole into memory to upload (`:212`), which fails above 2 GB.
- [ ] **A17 · P2 · Uploads.** The 4 GB limit reads `Content-Length` only (`server/src/service.js:388`): an upload sent in chunks has none. An upload that breaks leaves half a file in `input/` and a draft job. A bad `%` in a file name, or bad JSON in a body, answers 500, not 400 (`service.js:386`, `:78`).
- [x] **A18 · P2 · Settings are saved unchecked.** *Done: every setting held to its default's type, with ranges and choices, when saved and when read at start; an inbox folder that cannot be opened is said, and no longer stops the start.* `server/src/settings.js:54-62`, `:183`: `maxTriangles: "lots"`, a negative hole size, `inbox.folder: 42` are all kept as sent, and a bad folder can stop the next start. Check each value against the default's type and a range. *Verified.*

## B. Security

The base is sound (see "Already right" at the end). These close what is left.

- [x] **S1 · P1 · The AI model's tool guard can be walked round.** `server/src/agent.js:274-282` against `:197-206`. The blocked tools (`scan_open`, `project_load`, `session_reset` …) and "write files only inside the job folder" are checked for `banana` and `banana_batch`. But `banana { tool: "bananascan_batch", arguments: { calls: [...] } }` goes to the engine unchecked, with any tool and any path inside it. And only a top-level `path` is looked at: not `to`, `saveTo`, or `{ "$file": … }`. A model that misbehaves, or is steered by text in a description or a scan file, could write STEP, STL or JSON files anywhere the person can, or open another project. Fix: handle `bananascan_batch` as `banana_batch`; walk the arguments at every depth for path-like keys; add a test. *Read.* **Fixed 17 Nov:** `bananascan_batch` through `banana` runs as `banana_batch`, a batch inside a batch is refused, and `path`, `saveTo`, `to`, `file` and `$file` are checked at every depth (`server/test/agent.test.js`).
- [x] **S2 · P1 · Links are let through by the start of their address.** `desktop/main.cjs:87`, `:92` and `desktop/engine-window.cjs:59` use `url.startsWith(origin)`. `http://127.0.0.1:8470@evil.example/` starts with the origin and is another site, which would load in an app window with the app's bridge. Fix: `new URL(u).origin === origin`. *Verified.* **Fixed 17 Nov:** `desktop/origin.cjs` compares parsed origins; used by both windows.
- [x] **S3 · P1 · No Content-Security-Policy.** `server/src/service.js:553`, `:458`. The page's escaping is careful, so this is the second line of defence: `default-src 'self'; img-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'` and `X-Content-Type-Options: nosniff` on every answer. Files under `/out/` are served on the same origin as the API: send them with `Content-Security-Policy: sandbox`, and as downloads unless they are pictures or PDFs. A few numbers go into the page unescaped (`server/public/app.js:450`, `:457`, `:464`): pass them through `Number()`. **Fixed 17 Nov:** the policy on every page, the import map let through by its hash; `nosniff` on every answer; a job's files and section SVGs sandboxed but for pictures and PDFs. Checked in the app: no violations. *Left:* the numbers on those three lines are being rewritten by the translation work; pass them through `Number()` there.
- [x] **S4 · P1 · Electron's fuses are not set.** There is no `@electron/fuses` step, so on the installed app `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS` and `--inspect` all work, and the asar is not checked. The app needs run-as-Node today (`server/src/engine.js:102`, `desktop/build/scan2cad.cmd`): see L5. At once: turn off `EnableNodeOptionsEnvironmentVariable` and `EnableNodeCliInspectArguments`, turn on `EnableCookieEncryption`. **Fixed 17 Nov:** `electronFuses` in `electron-builder.yml`; read back from a built executable: Node options and inspect off, cookie encryption on, run-as-Node on (L5).
- [x] **S5 · P2 · The shell trusts any caller.** *Done: each handler answers the service's own page only; permission requests refused but a click's clipboard write, full screen and pointer lock; `<webview>` refused.* `desktop/main.cjs:271-289`: check that `event.senderFrame.url` is the service's origin in each handler. Add `session.setPermissionRequestHandler(() => false)` (the app needs no camera, microphone or location), and refuse `<webview>` in `web-contents-created`.
- [x] **S6 · P2 · Linux: the settings file is readable by other users.** *Done: written `0600`, its folder `0700` (checked on Linux).* `server/src/settings.js:139` writes with the default mode. With no keyring, the keys in plain text and the engine's token can be read wherever home folders are open. Write it `0o600` and the folder `0o700` (`control.json` already asks for it, `desktop/main.cjs:349`).
- [x] **S7 · P2 · The service run alone: Chrome's debug port is open to the whole computer.** *Done: `--remote-debugging-pipe`, no port; a browser path from Settings taken only when it names Chrome, Chromium or Edge.* `server/src/browser.js:74-76`. Any program or user on the machine can drive that browser, and read local files through it. Use `--remote-debugging-pipe`. The browser's path from Settings is run as given (`browser.js:70-91`): take only a file named like a known browser.
- [x] **S8 · P2 · The engine inherits every environment variable** *Done: an allowlist, what Node and the system need and `BANANA_SCAN_MCP_*`.*, API keys among them. `server/src/engine.js:96-103`. Hand it only what it needs.
- [x] **S9 · P2 · A key follows a changed base URL.** *Done: a key never sent over plain http off this computer (refused on save); an address not the provider's own said in Settings.* `server/src/settings.js:174-177`: a provider with a key can be given another address, `http://` included, and the key is sent there. Warn in Settings when a keyed provider's address is not its own or not `https`.
- [ ] **S10 · P3 · Model downloads follow `main`.** `server/src/localModels.js:523`. The SHA-256 keeps it safe, but a file changed upstream means a 60 GB download that then fails. Pin the revision in the address.
- [ ] **S11 · P3 · The local runner takes requests from any program.** `server/src/localModels.js:557`: start `llama-server` with `--api-key` and a key made each launch.
- [x] **S12 · P3 · `deepMerge` takes `__proto__` from a patch.** *Done.* `server/src/settings.js:58-60`. It does not reach beyond the settings object; skip `__proto__`, `constructor` and `prototype` all the same.
- [ ] **S13 · P3 · Reload and developer tools are in the shipped menu.** `desktop/main.cjs:235-236`. Fine for you; for clients, behind a switch.
- [ ] **S14 · P2 · No watch on dependencies.** CI installs with `--no-audit`. Add a weekly `npm audit` job and Dependabot for npm and the Actions. Add a `SECURITY.md` with where to report a problem.
- [ ] **S15 · note.** `enable-unsafe-swiftshader` and `ignore-gpu-blocklist` apply to every window (`desktop/main.cjs:59-60`): the price of WebGL on odd GPUs, worth a line in the docs.

## C. In clients' hands: licensing (DRM) and keeping both sides safe

Said plainly first: **no copy protection in a desktop app holds against someone determined**, least of all one written in JavaScript. What it can do is stop casual copying, tie each copy to a customer, let you end a licence, and make a leak traceable. The contract and the updates do the rest. Aim for that, not for unbreakable.

Two facts about this app shape the plan:
- The service ships as plain, readable files (`resources/server`, `desktop/electron-builder.yml:23-30`). A licence check there is deleted with a text editor.
- With **Custom OpenAI-compatible** as the provider, a client points the app at their own address and reads every prompt and the whole method off the wire. That cannot be closed without removing the feature. The value to protect is the engine, the pipeline and the updates, not the prompts.

In order:

- [ ] **L1 · P1 · Sign the installers** (already on the list in `FEATURES.md`). This is the clients' safety before it is yours: they can tell the installer is yours and unchanged, and Windows stops warning. Keep the certificate off the development machine: a hardware token or a cloud signing service.
- [ ] **L2 · P1 · A licence file signed by you, checked offline.** A small JSON (customer, edition, expiry, seats, licence id) signed with an Ed25519 private key that never leaves you; the app carries the public key and verifies with `node:crypto`. Nothing to phone, so "nothing leaves this computer" stays true, and it works on an air-gapped shop floor. This alone covers most of what clients need.
- [ ] **L3 · P1 · Check it where the work is done, not in the page.** In the main process at start, in the service before a job starts (`JobStore.start`), and again at export (`finishPart`). One check in the UI is one line to remove.
- [ ] **L4 · P2 · Activation, if you need seat counts or to end a licence early.** A small server of your own, or a service made for it (Keygen, Cryptlex, Lemon Squeezy, Paddle). It binds a licence to a machine (a hash of Windows' MachineGuid, never the raw id), returns a signed token, and the app re-checks every few days with a grace period (14 days, say) so a client offline keeps working. Tell clients exactly what is sent (the licence id, the hashed machine id, the version) and nothing about their scans.
- [ ] **L5 · P2 · Make the check hard to cut out.**
  - Bundle and minify the service into the asar (or compile it to V8 bytecode), so it is no longer loose files. Banana Scan must stay as it is: plain files, with its source.
  - Turn on the fuses `EnableEmbeddedAsarIntegrityValidation` and `OnlyLoadAppFromAsar`.
  - Turn off `RunAsNode`. That needs two changes first: start the engine's agent server with Electron's `utilityProcess` in place of `ELECTRON_RUN_AS_NODE` (`server/src/engine.js:93-105`), and give the `scan2cad` command a mode of the app itself in place of running the app as Node (`desktop/build/scan2cad.cmd`).
  - Hide developer tools and remote debugging in the shipped build (S13).
- [ ] **L6 · P2 · A trial and the licence's screen.** A trial that is honest about its limit (a number of parts, or a mark on the report), a place to paste the licence, its state and expiry, and "release this computer" to move it. Keep the last time seen, so setting the clock back does not extend a trial.
- [ ] **L7 · P2 · Make a leak traceable.** Write the licence id into the STEP's header, the report and the inspection PDF. A copy passed on then names its source.
- [ ] **L8 · P1 · Updates that clients can trust** (F1). Signed, checked by the app before they install, from a release address of your own (the repository is private). This is how a security fix reaches a client.
- [ ] **L9 · P1 · Before the first sale, have a lawyer read three things.** I am not one, and these are worth an hour of theirs:
  - **The AGPL boundary.** Banana Scan is AGPL and a fork of someone else's work, so it cannot be relicensed. The app treats it as a separate program and ships its source, which is the right shape; have that confirmed for commercial sale.
  - **Licence checks must not reach the engine.** A client must stay free to run, change and replace Banana Scan. Keep `resources/engine` out of anything the integrity or licence check covers.
  - **The terms.** `LICENSE` reserves all rights but is not an end-user agreement: clients need a grant to use it, the limits, and a disclaimer for parts made from *inferred* geometry (the app predicts what the scanner missed; a client must check a part before it goes into anything that matters).
- [ ] **L10 · P1 · A privacy note for clients, in the app.** What goes to the model provider (measurements, pictures, file names: the consent text says it already), that you receive nothing, where keys are kept, and that the app has no telemetry. If L4 is built, what activation sends.
- [ ] **L11 · P2 · Keep your own keys safe.** The licence-signing key and the code-signing certificate: off the development machine, backed up, with a plan for replacing one that leaks (a second public key built in ahead of time). Build releases in CI only, from a tagged commit, and publish an SBOM with each.
- [ ] **L12 · P2 · Support without exposure.** A diagnostics bundle (F8) that never holds keys or the token, so a client can send you a failing job safely.

## D. Reliability

- [ ] **R1 · P2 · The PC goes to sleep mid-run.** Nothing holds it awake: an overnight batch stops when Windows sleeps. Use `powerSaveBlocker.start('prevent-app-suspension')` while a job runs.
- [ ] **R2 · P2 · A local model stays in GPU memory after its job**, until the app closes (`server/src/localModels.js:588`, called only on close and remove). Unload it after some idle minutes, and offer "Unload". A runner left over when the app is killed keeps its memory: look for it at start.
- [ ] **R3 · P2 · The engine's port is fixed.** `server/src/config.js:36`, `server/src/engine.js:56`. The service moves to a free port when its own is taken; the engine does not.
- [ ] **R4 · P2 · No check of free disk space** before a model download (up to 63 GB) or a run.
- [ ] **R5 · P2 · Logs and job folders only grow.** `scan2cad.log` is appended to forever (`desktop/main.cjs:77`); each job keeps its input copies, transcripts, pictures and deviation files. Rotate the log; see F12.
- [ ] **R6 · P3 · A point cloud is read in one go.** `server/src/pointcloud.js:146` reads the whole file into memory, which fails above about 2 GB: read large clouds as a stream. (`/scan-points` reads the cloud again on every request, `server/src/service.js:526`, but measured it costs 0.1 s for 1.25 million points: leave it.)
- [ ] **R7 · P2 · A full context can end a run.** One very long answer can overflow a small model's context before the hand-over (`server/src/agent.js:374`) is reached. Catch the provider's "context too long" error and hand over then.
- [ ] **R8 · P3 · Cancel is slow and leaves the engine building.** It waits for the engine's current call, up to 40 seconds (`server/src/engine.js:210-228`). Call `reverse_build_stop` on cancel.
- [ ] **R9 · P2 · The main window has no crash handler.** The engine window has one (`desktop/engine-window.cjs:68`); the main window going blank has none. Reload it on `render-process-gone` and `unresponsive`.
- [ ] **R10 · P3 · A full disk stalls the queue.** `server/src/jobs.js:427`: if the save in `finally` throws, the next job is never started.
- [ ] **R11 · P3 · In a browser, after the service restarts**, the page's token is stale and every call fails with an alert. Say "open the new address".
- [ ] **R12 · P3 · A 5-minute limit on loading a model** (`server/src/localModels.js:575`) may be short for a 63 GB file on a hard disk.
- [ ] **R13 · P3 · PCD files are accepted but read as text** (`server/public/index.html:47`, `server/src/pointcloud.js:146`): a binary PCD fails as "only N points". Read its header, or stop accepting it.
- [ ] **R14 · P3 · Small things.** Pictures saved in the same millisecond overwrite each other (`server/src/agent.js:403`). The opening comment of `server/src/settings.js` still says keys are plain text.
- [ ] **R15 · P2 · Tests to add.** For S1, A1, A4 and A11. There are none for the desktop shell (the link guard, the IPC handlers), none with the engine in CI, and no lint step.

## E. The UI

- [x] **U1 · P2 · Native `alert()` and `confirm()` in about twenty places.** They block the window and look foreign. Use messages and dialogs in the app's own style. *Done 17 Nov (redesign): the app's own dialog and messages (public/ui.js); none of the system's boxes is left.*
- [ ] **U2 · P1 · A running job says too little.** Show time elapsed, cost so far, and turns of the budget, live in the header, and progress on the taskbar button (`setProgressBar`). Today the cost appears only when the detail is redrawn. *Mostly done 17 Nov: a run lists its steps ticked off with their times, the time so far and the AI model's spend of its limit (and, for the engineer, its turn of the budget), live. Not done: progress on the taskbar button, which needs desktop/main.cjs.*
- [x] **U3 · P2 · Uploading a large scan shows nothing.** A progress bar per file; a failed upload cleans up its draft job. *Done 17 Nov: the upload's progress over the job and in its line; one that breaks off is deleted for good, draft and all.*
- [x] **U4 · P2 · The jobs list.** Search, filter by status, sort, rename, select several to delete, and a small picture of each part (its `_model.png`). *Done 17 Nov: search, filter by how each went, order (newest, name, best match), rename (the ⋯ menu or a double click on the name), several picked to delete, and each part's picture in its line.*
- [x] **U5 · P2 · Keyboard and screen readers.** Job rows are `li` with a click handler (`server/public/app.js:889-893`): not reachable by Tab. The drop area takes focus but Enter does nothing. Add visible focus, and `aria-live` on the status and the log. *Done 17 Nov (redesign): the jobs are buttons, Enter on the drop area picks files, focus is shown, the tabs are tab lists with arrow keys, the verdict and messages are live regions.*
- [x] **U6 · P2 · Settings.** Save leaves the dialog open and ✕ discards changes unasked. "Load list" and "Test" save everything first (`app.js:1340-1350`). A key typed here is saved unchecked, while the setup checks it with the provider (`/api/check-key`): do the same here. Add "Back to defaults". *Done 17 Nov (redesign): Save applies and closes, Cancel and ✕ ask before dropping changes, Load list saves only the key, the tests say they save.*
- [x] **U7 · P2 · The first minute.** Dropping a scan before the engine's note is accepted gives an alert (`app.js:1050`): offer the note right there. Ship one sample scan and a "Try it with a sample part" button, so a new client sees a result before they scan anything. *Done 17 Nov: a scan dropped before the engine's note is accepted is kept, the note pointed at, and the scan goes in once the engine starts; "Try it with a sample part" builds the bench's synthetic plate, made on demand (server/src/sample.js).*
- [x] **U8 · P2 · A failed job should say what to try.** By cause: no closed solid (check the axes, prepare the scan, add a hint), the model unreachable, the local model too large. With "Copy details". *Done 17 Nov (redesign): each failure in plain words with what to try, Try again, Restart engine or Settings, and the raw message under Details.*
- [x] **U9 · P3 · The header pills do nothing.** Engine: start, restart, show its log. Model: open its settings. *Done 17 Nov: the pills open the engine's and the AI model's settings; in Simple a warning chip starts the engine or opens the model's settings when either needs it.*
- [x] **U10 · P3 · The drop area names four formats**; the app also takes ASC, XYZ, PTS point clouds and STEP (`server/public/index.html:51`). *Done 17 Nov: the drop area names every format taken, meshes and point clouds.*
- [x] **U11 · P2 · Delete is for good.** `server/src/jobs.js:334`. Send the folder to the Recycle Bin (`shell.trashItem`), or offer Undo for a few seconds. *Done 17 Nov: a deleted job goes to the trash in the jobs folder (jobs/.trash) for a week, with Undo; Undo also after deleting several.*
- [x] **U12 · P3 · The 3D view.** No handling of a lost WebGL context (the view goes blank after a GPU reset); a screenshot button; a switch for light and dark (it follows the system only). *Done 17 Nov: a lost graphics context is said over the view, with Start the view again; Picture saves the view as a PNG; the view's background as the app, light or dark.*
- [ ] **U13 · P3 · The activity log.** Filter by kind (thoughts, tools, errors), copy, and show the pictures the model saw in line (they are saved in the job's `agent/` folder). *Mostly done 17 Nov: filter by kind (steps, the model's notes, tools, errors), Copy, and a line count. Not done: the pictures the model saw, in line.*
- [ ] **U14 · P3 · Results.** "Save all as a zip", drag a file out to a CAD window, and "Open the STEP in …" (FreeCAD, Fusion, SolidWorks) as the slicers are offered. *Partly done 17 Nov: every file in one zip, first in More files. Not done: dragging a file out to a CAD window, and "Open the STEP in …": both need desktop/main.cjs.*

## F. Features to add

Not in `FEATURES.md` yet. The first four matter most with clients.

- [ ] **F1 · Updates in the app**: "a new version is ready", signed (L8).
- [ ] **F2 · Pause and pick up a run**, and keep the checkpoint when a run is cancelled (A14).
- [ ] **F3 · A cost estimate before a run** (the model's price times a typical part), a total for the month, and a monthly limit.
- [ ] **F8 · A diagnostics bundle** for support: the job's record, log and transcript, the app's log, the settings without keys (L12).
- [ ] **F4 · Presets for parts**: material, process, tolerance and description saved under a name. For the inbox: a details file beside the scan, or a subfolder per preset, so unattended scans carry their details too.
- [ ] **F5 · Run again with another model, and two runs side by side.** The bench compares runs; the results page could.
- [ ] **F6 · A fallback model** when the first is down, limited or refuses.
- [ ] **F7 · The queue**: reorder, pause, "run tonight".
- [ ] **F9 · What was sent**: a viewer of the transcript, for a client who must know what left the building, and an option to keep file names out of what the model reads.
- [ ] **F10 · A macOS build.** The model catalogue and the code already speak of Apple Silicon; the installer has no Mac target.
- [ ] **F11 · A tray icon**: keep working with the window closed, start with Windows for the inbox.
- [ ] **F12 · Storage**: jobs and models by size, and clean-up rules (drop transcripts and checkpoints of parts older than N days).
- [ ] **F13 · The report under the client's name**: their logo and company on the inspection PDF.
- [ ] **F14 · Export choices**: a naming pattern, inch output, STEP AP214 or AP242.

## H. Speed and memory, measured on real scans

Run on 17 November 2026 on the scans in `testdata/` (Artec 3D's, 0.5 to 6.1 million triangles, and a point cloud of 1.25 million points), through a separate copy of the app with its own folders and ports. **Built-in route only, no AI model: nothing was spent.** The AI route on these parts was not run: it costs money, and that is yours to say.

End to end:

| Scan | Size | Job took | Where the time went | Fit |
|---|---|---|---|---|
| `gear.stl` | 500 k triangles, 24 MB | 10 min 3 s | model 533 s | 6.7 % within ±0.1 mm |
| `Industrial Part_points.ply` | 1.25 M points, 29 MB | 1 min 39 s | model 30 s, verify 19 s, wrap 18 s | 13.3 % within ±0.1 mm |
| `Compressor.stl` | 1.5 M triangles, 72 MB | 8 min 12 s | model 374 s, repair 52 s | 3.8 % within ±0.1 mm |
| `product part.stl` | 3.4 M triangles, 163 MB | 4 min 13 s | repair 91 s, model 58 s, verify 41 s, align 39 s | 7.4 % within ±0.2 mm |
| `Metal part_2.obj` | 6.1 M triangles, 254 MB | 9 min 12 s | repair 391 s, align 68 s, model 29 s, inspect 24 s | 5.4 % within ±0.1 mm |

The app's own stages, each alone in a process:

| Stage | Input | Time | Peak memory |
|---|---|---|---|
| Point cloud to splats (`cloudToSplats`) | 1.25 M points, binary PLY | 5.5 s | 319 MB |
| The same | as text with normals, 56 MB | 7.5 s | 594 MB |
| The same, normals estimated | as text without normals | 12.5 s | 652 MB |
| Closing a cloud by its normals (`closeCloud`) | 144 k points / 1.25 M points | 5.2 s / 24.3 s | 238 / 439 MB |
| Checking an STL (`checkStl`) | 0.5 M / 1.5 M / 3.4 M triangles | 1.6 / 5.8 / 13.6 s | 337 / 822 / 1276 MB |
| Doubled-skin check (`doubledSkins`) | 144 k / 1.25 M points | 1.0 / 0.2 s | about 100 MB |
| Points for the 3D view (`/scan-points`) | 1.25 M points | 0.1 s | 114 MB |

What follows from it:

- [ ] **O1 · P1 · The built-in route spends minutes on parts it cannot model.** The gear took 10 minutes, 533 s of it modelling, for 6.7 %. Each `reverse_body_review` against a 400 k-triangle scan took 80 to 135 s there, and the route asks for up to fourteen. Three fixes in `profileRoute` (`server/src/pipeline.js:1029`):
  - Each single profile is reviewed twice: at `:1067` for its score and again at `:1090` (`reviewOf`) for its missing and extra volume. Take both from the first.
  - Stop when the best single profile is poor (under 20 %, say): skip the combinations and say "this part is beyond the built-in route: set up an AI model". On these four scans that alone saves most of the time.
  - Rank the candidates on a thinned scan; review only the one kept in full.
- [ ] **O2 · P1 · To check: reduction leaves the scan rougher than the tolerance it is scored at.** On all four meshes the run warned "Repairs doubled the scan's noise": 0.025 → 0.18 mm (gear), 0.023 → 0.27 mm (compressor), 0.007 → 0.32 mm (product part), 0.017 → 0.36 mm (suspension bracket), each after "reduced to ≤ 400 000 triangles". The tolerance was chosen before (`pipeline.js:384` uses the first `scan_qa`): ±0.1, ±0.1, ±0.2 and ±0.1 mm. If the noise figure means what it says, no model can reach its target on such a scan, an AI model included, since the same limit applies to it (`pipeline.js:356-361`). Fix: reduce to a deviation held under a share of T, not to a count; or let the limit grow with the part. Check with one AI run on the gear, with and without the limit.
- [ ] **O3 · P2 · To check: marker dots are found on scans that have none, and removing them is slow on a large mesh.** These are Artec scans, made without Revopoint dots: 1 "dot" was removed on the gear, 4 on the compressor, and 16 on the suspension bracket, where cutting them out took 315 s on 6.1 million triangles. Each is a patch of the part cut out and filled. Look at those 21 places; then a switch per scan (today it is in Settings alone), and more evidence asked for before cutting (several dots of one size, a file from Revo Scan).
- [ ] **O4 · P2 · Repair and alignment run on the whole mesh, and it is reduced only after** (`pipeline.js:252-361`). On 3.4 million triangles: inspect 14 s, repair 91 s, align 39 s, then reduced to 400 k. On 6.1 million: open 12 s, inspect 24 s, repair 391 s, and the engine's page held 5.5 GB of memory, which a 16 GB computer will not have to spare. Reduce in two steps: to about 1.5 million on opening, to the final size after repair. Warn before opening a scan this large.
- [x] **O5 · P1 · `checkStl` can be 7 times faster on a third of the memory.** *Done: on typed arrays, the same answers to the last digit on the gear, compressor, cam gear and product part; 13.0 → 1.9 s and 1280 → 549 MB on 3.4 million triangles (the file itself 164 MB of that).* `server/src/verify.js:33` keys every vertex and edge by a string in a `Map`. A version on typed arrays gave the same answers on all three files (triangles, vertices, open edges, degenerate triangles, volume to 0.001 mm³): 13.6 → 1.9 s and 1276 → 382 MB on 3.4 million triangles. How: read the floats straight from the buffer; weld vertices in an open-addressing table over the coordinates rounded to 1 µm (`Int32Array`); write each edge as `lo · 2²⁶ + hi` into a `Float64Array`, sort it, count the runs. *Measured with a prototype kept outside the repository.*
- [ ] **O6 · P1 · The heavy stages run on the service's one thread, which in the desktop app is the app's main process.** While `cloudToSplats`, `closeCloud`, the normals or `checkStl` run (5 to 25 s each above), no request is answered and the window's menus and messages wait. In the end-to-end run, a client asking for a job's state once a second lost its connection in 4 of the 5 jobs, and its slowest answer in the fifth was 4.6 s; with the engine at work and the service idle, the same request takes 2 ms. Which stage dropped the connections was not pinned down. Fix: run these stages in a worker thread (`node:worker_threads`, the arrays handed over, not copied). The command line already retries its reads four times (`server/bin/scan2cad.mjs:116`), which looks like the same thing met before.
- [x] **O7 · P2 · `/api/state` waits for the engine.** *Done: the status last known, asked again in the background at most every 2 s; waited for (1.5 s at most) only when none is known, or after the engine connects or closes.* It asks the engine for its status on every call (`server/src/service.js:131-139`). With the engine busy on a large mesh, 41 of 58 calls took over a second, the slowest 3 s; the page asks every 10 s and on every engine event. Answer from the last status known, and refresh it in the background.
- [ ] **O8 · P2 · A point cloud's job folder is three times its file.** The splats written for the engine are twice the cloud's size and stay in `input/` (a 29 MB cloud: 88 MB). Remove them once the scan is open. Every job also keeps its whole scan (254 MB for the bracket): see F12.
- [ ] **O9 · P3 · A text point cloud takes twice the memory of a binary one** (594 against 319 MB for the same points), and without normals twice the time. Fine once it is off the main thread (O6); parse it in pieces if clouds grow.
- [ ] **O10 · P2 · Say what the built-in route is for.** On real parts with teeth, ribs and cast shapes it reached 4 to 13 %. That is its design (extruded profiles), but a client who skips the AI model sees only a bad part after ten minutes. Say so at setup and on the result, with O1's early stop.

## G. Tips

- Fix A1, A2, A3, S1 and S2 before anything else here: each is small, and each is the kind a client finds for you.
- Do L1, L2 and L3 together. A signed licence with no signed installer protects you and not the client; the reverse leaves you with nothing to sell.
- Keep Electron on a supported line (the newest three majors get fixes): check once a month, and after each bump run the bracket through the profile route as you do for an engine move.
- Protect `main`: releases only from tagged commits built in CI, never from a development machine.
- Write one page saying what the app trusts and what it does not (the local user: yes; other users on the machine, web pages, the AI model's output, scan files: no). Half of section B falls out of it.
- When a client reports a bad part, the transcript and `result.json` in the job folder are the whole story: F8 makes that one click.

## Already right

Worth knowing what not to touch:
- The service listens on 127.0.0.1 only, refuses foreign `Host` and `Origin`, and needs a token made each launch, carried as an HttpOnly, SameSite=Strict cookie.
- API keys are kept in the system's secure store, never sent to the page, and a key the store cannot open is kept, not lost.
- Every window has `contextIsolation`, `sandbox` and no Node; the bridge to the shell is five calls, each checked.
- The inspection report is printed with JavaScript off, and its text is escaped.
- Files served from a job, and the static pages, are held to their folder.
- The runner and every model are downloaded against a pinned SHA-256.
- CI pins its Actions by commit and has read-only permissions.
- The engine is pinned, and its source ships in every installer.
- The page escapes what it shows, in every place checked but the three in S3.
- 183 tests pass; no dependency has a known vulnerability today.
