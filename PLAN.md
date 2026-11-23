<!-- SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary -->
# Scan2CAD Local: review of 18 November 2026, and the plan

Review of the whole project at `7197abc` on `dev` (version 0.8.0), with the uncommitted work of another session in the tree (`pockets.js` and its changes to `bars.js`, `pipeline.js`, `profile.js`, `report.js`, `scanwork.js`): that work was not reviewed and is not touched by this plan.

`AUDIT.md` (17 Nov, bugs, security, licensing) and `DESIGN_AUDIT.md` (17 Nov, the redesign) are nearly all ticked off. This file is what is new since, what those two left open, and the order to do it in. Nothing was changed in the code: this is the list and the plan.

**What was looked at.** Read in full: all of `desktop/` (the shell, the updater, the installer script, the build), `server/src/service.js`, `jobs.js`, `settings.js`, `llm.js`, `agent.js`, `engine.js`, `inbox.js`, `browser.js`, `zip.js`, `openfiles.js`, `providers.js`, `server/public/index.html`, the CI workflows, and the three audit and feature files. Read in part: `pipeline.js`, `localModels.js`, `cost.js`, `exportnames.js`, `pointcloud.js`, `server/public/app.js`, and how the engine's agent server takes file paths (`engine/mcp/src/mcp.js`).

**What was run.** The service on its own in a scratch copy (its own folders, port and token; copies of six of your jobs; no engine started, no model called, nothing spent), walked at 1280 × 800 and at the window's smallest size, Simple and Engineer. Three suspected bugs tried against it with `curl`. `npm audit` on `server`, `desktop` and `engine/mcp`: 0 known vulnerabilities in each.

**What was not done.** The tests were not run (shared machine). The Electron shell and an installer were not driven. No AI run. The geometry code (`profile.js`, `bars.js`, `snap.js`, `angles.js`, `markers.js` and the like) was not reviewed: the bench and the engineer's review cover it better than a read does. The nine other languages were not looked at on screen.

How sure each item is: **verified** (run and seen), **seen** (on screen in the scratch copy), **read** (followed in the code, not run), **to check**.
Priorities: **P1** before a client gets the next build, **P2** soon, **P3** when convenient.

---

## The short version

1. **A page from any other local port can drive the app** (SEC-1, verified). It is the one real hole found: small to close, and it should go first.
2. **Updates are built but not switched on** (REL-1). The keys are in, the address is empty, so no client can receive a fix. Nothing else in this file reaches a client until that is done.
3. **Names outside plain English letters break files** (BUG-1 verified, BUG-2 read): a download fails outright, or "Gehäuse" becomes "Geh_use" and "部品" becomes "part". The app ships in ten languages.
4. **The window breaks at its own smallest size** (UX-1, seen), and the 3D view traps the mouse wheel (UX-2, seen).
5. **The spend limits only work with OpenRouter, Anthropic and local models** (COST-1). With OpenAI, Gemini and the rest, only the 70 turns bound a run.
6. **The page has no test** (QA-1): 2,900 lines of `app.js`, and the two layout problems above are what that lets through.
7. For advanced users nothing needs removing. What is missing is speed and reach: keyboard shortcuts, actions on several parts, settings that move between computers (PRO-1 to PRO-5).

---

## A. Security

- [x] **SEC-1 · P1 · verified · Requests from any local page are accepted.** `server/src/service.js:954-957` lets a changing request through when its `Origin` is any loopback address on any port. The token cookie is `SameSite=Strict`, but a "site" has no port: a page served from `127.0.0.1` on another port, in the same browser or session, sends the cookie too. `readJson` (`:163`) takes a body of any content type, so no preflight stops it. Tried: `POST /api/settings` with `Origin: http://127.0.0.1:9999` and `Content-Type: text/plain` answered 200 and saved. **Done 18 Nov:** a changing request must carry the service's own origin, port included, when it sends one; an `/api` request the browser marks `Sec-Fetch-Site` other than `same-origin` or `none` is refused, reads too; a non-empty body not sent as `application/json` answers 415 (`crossOriginRefusal`, `readJson` in `service.js`). The page, setup and the command line already send JSON. Tested in `server/test/localpages.test.js`, and the page checked in a scratch copy opened as `localhost`. Not tried: the desktop app's Help → Save diagnostics (a download the shell starts, expected to be marked `none`).
  - **What it allows:** change a provider's address (the key and the scans then go there, SEC-2), move the inbox to another folder, start paid runs, remove local models, quit the app. Reading answers is not possible.
  - **Who can reach it:** in the desktop app, only the engine's own page (same session, port 7417). With the service run alone in a browser, any page of any local server open in that browser.
  - **Fix:** in the request guard, (1) an `Origin`, when sent, must be the service's own, port included; (2) refuse `/api` when `Sec-Fetch-Site` is sent and is not `same-origin` or `none`; (3) `readJson` answers 415 unless the body is `application/json` (check the page's `api()` helper and `server/bin/scan2cad.mjs` send it).
  - **Done when:** `server/test/security.test.js` has the three cases, and the command line and the page still work.
- [x] **SEC-2 · P2 · read · A key follows its provider to any https address.** `server/src/settings.js:396-404`. AUDIT S9 stopped plain http and added a note in Settings; a changed address still gets the key at the next call. **Fix:** a key is kept with the address it was saved for: a patch that changes a keyed provider's address without giving the key again drops the key (the page then asks for it, naming the new host). `custom` is exempt only while it has no key. **Done 18 Nov:** a save that changes a keyed provider's address without a key beside it drops the key (stored, encrypted or locked) and says so (`keyDropped`); the page asks first, "Change the address" or "Keep the old address", and says it after; a key in the environment goes to the provider's own address alone. Texts in all ten languages. Tested in `vault.test.js` and `security.test.js` (S9 now: a new http address alone drops the key rather than refusing the save); both answers checked on the page with the Custom provider. The page shows the address field for Custom only, so for the other providers this guards the API rather than the page.
- [x] **SEC-3 · P2 · read, to check with the engine · The AI model's file guard and the engine disagree on where a relative path starts.** `server/src/agent.js:318` resolves it against the job's `input/`. The engine resolves it against the folder a scan or project was last opened from or saved into (`engine/mcp/src/mcp.js`, `server.relativeTo`). When that is the job's own folder (its checkpoint is saved there), `../<another job>/out/x.step` passes the guard and lands in another part's folder. It cannot leave the jobs folder. Also `bananascan_read`'s own `path` is not checked at all (`:317`). **Fix:** the guard refuses `..` in a relative path and hands the engine the absolute path it checked; `bananascan_read` is held to the job's folder. **Done when:** a test in `agent.test.js` for both, and one run with the engine in `engine.test.js`. **Done 23 Nov:** the engine takes a relative path from the folder it last opened from or saved into, kept across restarts (seen with the pinned build: another job's `input/`). `enginetools.js confineCall` takes it from the job's `input/`, refuses `..` (and what Windows may read as it, a drive's `C:x`, a hidden stream), and hands the engine the absolute path it checked, in a batch too; `bananascan_read` is held to the job's folder. Closed on the way, each a way past the guard: a batch call's arguments as JSON text, a `$file` in place of a whole call or of a path, a path in a list, `__proto__`. `enginetools.test.js`; with the engine in `engine.test.js`.
- [x] **SEC-4 · P2 · read · The guard's lists are kept by hand against an engine that moves.** `BLOCKED_TOOLS` (`agent.js:21`) and `PATH_KEYS` (`:297`) were written for one engine build; the pin in `engine.json` has moved many times since. A new tool that opens a file, or a new argument that names one, is let through unseen. **Fix:** a test that reads the pinned engine's tool list (`engine/mcp/src/commands.json`) and fails for any tool not in a reviewed list kept beside the guard (each marked: reads, writes, opens, or neither). Moving the pin then forces the look. Add it to "Moving the engine" in the README. **Done 23 Nov:** what names a file, and what opens or replaces the session (`discard`, a required file to read), is read from the engine's tool schemas as it runs; the lists by hand are the floor. `mesh_merge_open`, let through until now, is kept from the model. Every tool of the pinned engine is in `enginetools.js` `REVIEWED` (opens, reads, writes or none), and `engine.test.js` fails for a tool or a file input that is not, against the running engine (`commands.json` has no plugin's tools, so not the reverse tools). In the README's "Moving to a newer Banana Scan".
- [ ] **SEC-5 · P1 · read · `SECURITY.md` still has no contact.** Line 13: `SECURITY-CONTACT-TO-BE-FILLED-IN`. It ships to clients as is.
- [ ] **SEC-6 · P3 · read · Small hardening, one sitting.**
  - The engine's token is made once and kept for ever (`settings.js:283-286`). Make one each launch, as the service's is.
  - The installed app takes `SCANLOCAL_API_TOKEN` from the environment as it is (`desktop/main.cjs:855`): a short fixed one works. Take it only from the sources or with `--devtools`.
  - `guardLinks` (`main.cjs:121-135`) has no `will-redirect` check; add it, and the fuse `grantFileProtocolExtraPrivileges: false` in `electron-builder.yml` (the PDF print loads a file with scripts off, so it should not need them: check).
  - A model id from the request goes to `lms get <id>` as written (`localModels.js:1061`): refuse one that starts with `-`.
  - `settings.json` with `"keys": { "x": null }` stops the start (`settings.js:316`): hold each entry to an object on load.
  - A PLY's point count is taken from its header before anything is allocated (`pointcloud.js:175-177`): check it against the file's size first. It runs in a worker, so today it only fails the job.

## B. Bugs

- [x] **BUG-1 · P1 · verified · A file whose name has a letter outside Latin-1 cannot be downloaded.** `service.js:834` puts the name into `Content-Disposition` as it is; Node refuses the header and the answer is 500, "Invalid character in header content". Tried with `部品.step`. It happens as soon as a naming pattern is set, since `exportnames.js:20` (rightly) keeps such letters. **Fix:** one helper for every download (`out`, `zip`, DXF, transcript, diagnostics): `filename="<ASCII fallback>"; filename*=UTF-8''<encoded>`. **Done when:** `sentroutes.test.js` or `uploads.test.js` downloads a part named in Japanese and in German. **Done 18 Nov:** every download goes through `attachment()` in `service.js` (`filename` in printable ASCII, `filename*` in UTF-8): the part's files, the zip, the DXF, the transcript and the diagnostics. `localpages.test.js` downloads `部品.step`, `Gehäuse.step` and a name with a quote and brackets.
- [x] **BUG-2 · P2 · read · With the default naming, every letter outside a–z is lost.** `pipeline.js:56-59` `safeName` keeps `[\w-]` only: `Gehäuse.stl` gives `Geh_use.step`, `部品.stl` gives `part.step`. The zip's name (`service.js:653`) and the DXF's (`:750`) do the same. **Fix:** keep letters and digits of any script (`\p{L}\p{N}`), as `exportnames.js` does; keep Windows' reserved names out (`CON`, `NUL`, a trailing dot or space) there and in `jobs.js:469`. Parts already built keep their files. Do it with BUG-1, never before it. **Done 18 Nov:** `safeName` keeps letters, marks and digits of any script, put together first (NFC), cut at 60 characters without splitting one, and never a device name (`CON` gives `CON_`); the zip and DXF use it. `jobs.js` `inputPath` drops a trailing dot or space and puts `_` before a device name. A part built before, or renamed since, keeps its files: `projectFiles` falls back to the one project in `out/` (this also fixes a change, or "Back to the part as built", after a rename, which looked for the new name). Tested in `units.test.js`.
- [x] **BUG-3 · P3 · read · Uninstalling leaves things behind without a word.** `desktop/build/installer.nsh` `customUnInstall` removes "Open with" only. "Start with Windows" stays as a dead start-up entry, and the downloaded models (tens of GB in `%LOCALAPPDATA%\Scan2CAD Local\models`) stay with nothing said. **Fix:** remove the login item; ask once whether to remove the models and the settings, saying how large they are; never touch `Documents\Scan2CAD`. **Done 18 Nov:** the uninstaller removes the "Start with Windows" entry (`HKCU…Run` and `StartupApprovedRun`, value `local.scan2cad.app`, the app id Electron names it by) and asks once, default No, whether to remove the downloaded models (their size said) and the settings with the saved keys; `DocumentsScan2CAD` is never touched. Not during an update, not in a silent uninstall. The installer compiles with it; the uninstall itself was not run here (it would remove your installed app).
- [x] **BUG-4 · P3 · seen · Files with no path land loose in the jobs folder.** The engine's output folder is the jobs folder itself (`engine.js:179`, `--out`). `Documents\Scan2CAD\jobs\Banana-body.step` (12 MB, 15 Nov) belongs to no part and is neither listed nor cleaned. **Fix:** an output folder of the engine's own in the config folder, counted in Settings → Storage and emptied by the clean-up. **Done 23 Nov:** `config/engine-out` is the engine's output folder; what is older than a day in it goes as the engine starts and before each job. Not a row in Settings → Storage: it empties itself. What already lies in the jobs folder is left as it is.
- [ ] **BUG-5 · P3 · read · Small ones.**
  - A scan named on the app's command line while it already runs is looked for in the first copy's folder: `main.cjs:836` ignores `workingDirectory`.
  - Cura's newest version is picked as text (`slicers.cjs:42`): 5.9 beats 5.10. `cadapps.cjs` has `newestFirst`.
  - One half-written line empties a part's whole activity log (`jobs.js:480-487`): read line by line.
  - "Save all as a zip" is made in memory, on the service's own thread (`service.js:649`, `zip.js:38`): a 150 MB STL holds every other request for seconds. Stream it, or use a worker as `cloudwork.js` does.
  - "Open with" on Windows leaves out PCD and PTX (`installer.nsh:31-37`); Linux's list has no point clouds (`electron-builder.yml:98`).
- [ ] **BUG-6 · to check · Carried over from the audits.** AUDIT A12 (one run with an OpenAI key), S3's last line (three numbers through `Number()`), DESIGN_AUDIT D22 (the nine-minute repair that did not come back).
- [ ] **BUG-7 · to check · Many parts.** `/api/state` sends every job every 10 seconds and the start reads every `job.json`. Try with 2,000 job folders; page the list if it drags.

## C. Money

- [x] **COST-1 · P2 · read · The limits apply to three kinds of model only.** A call's cost is known for OpenRouter (it says), Anthropic (`ANTHROPIC_PRICES`, `llm.js:281`) and a local model (nothing). For OpenAI direct, Gemini, DeepSeek, xAI, Mistral, Groq and a custom address it is `null` (`llm.js:210`), so neither the limit per run nor the monthly one can stop anything. The app says so after the run. **Fix, in order:** (1) say it before the run, in the cost line under the drop and in Settings beside the limit; (2) a price field per provider in Settings (dollars per million tokens in and out), which makes the cost known for any of them; (3) a token limit per run that always applies. **Done 18 Nov:** all three. (1) Before a run: the cost line under the drop turns amber and says the spend limits cannot stop a run with this model, and Settings → AI model says where each model's cost comes from (`cost.js costSource`, `/api/cost` `cost`). (2) A price per provider and model, in dollars per million tokens read and written (`settings.prices`, `priceFor`), shown where nothing else says it: calls are priced from it (`llm.js costFromPrice`), for the main model, the second opinion and the fallback, and the estimate uses it. (3) A token limit per run in millions (`llm.maxRunMTokens`, 0 for none), read and written together whatever they cost: warned at 80 %, stopped at it, for runs and changes, a run picked up counting what it used (`agent.js`, `pipeline.js tokenLimit`). Tested in `server/test/pricing.test.js`; checked on the page with OpenAI and a price given ($4.13 a part).
- [x] **COST-2 · P2 · to check · Claude through OpenRouter pays full price for every turn's history.** `openAiBody` (`llm.js:143`) sends no cache marks; the direct Anthropic path does (`:333`). A run rereads about 1.5 M tokens. **To do:** read OpenRouter's caching page, add the marks for `anthropic/*` models, and compare one part's cost before and after (needs your go-ahead to spend). **Done and measured 18 Nov:** OpenRouter's docs give automatic caching for Claude as one top-level `cache_control: { type: "ephemeral" }`, its breakpoint following the conversation; requests for `anthropic/*` models through OpenRouter now carry it (`llm.js openAiChat`, tested). Measured by replaying the first 20 model turns of a real run (job 20261118-204543-137600, M12 adapter), each request rebuilt from its record as the app sends it, to Claude Sonnet 5.5 through OpenRouter, the answers cut to 32 tokens: without the flag $0.689 for 341,341 tokens read; with it $0.108, 313,312 of them (92 %) read from the cache, 27,987 written — 84 % less, and more the longer a run goes, as the history grows. Every turn was served by one provider (Claude Platform on AWS), so no sticky routing was needed here. OpenRouter's reported cost includes the discount, so the spend limits count it as paid. The estimate for Claude through OpenRouter now prices its cache from OpenRouter's listed cache-read price (`cost.js priceOf`), not the full rate, which overstated it about sixfold. Spent on the measurement: $0.85 of the $1.50 agreed.
- [x] **COST-3 · P2 · read · The inbox can spend without asking.** It is on by default (`settings.js:67`), every scan in it is a run, and the monthly limit starts at none. Pointing it at a folder that already holds fifty scans starts fifty runs. **Fix:** when the inbox is switched on or moved to a folder with scans in it, say how many and about what they cost (`/api/cost` has the figure) and offer "only scans added from now on"; at setup, when a cloud model is chosen, ask for a monthly limit. **Done 18 Nov:** switching the inbox on, or moving it, to a folder that already holds scans asks first, with the count and what they would cost ("Build all N now" or "Only new scans", the safe one focused, as Esc); only new leaves the files where they are until they change (`inbox.js scansWaiting`, `skipExisting`, `/api/inbox/waiting`). The setup's cloud step asks for a monthly limit, $25 to start with. The inbox stays on by default (decision 3 not taken). Tested, and checked on the page: two scans in the folder, nothing built.
- [x] **COST-4 · P3 · read · Anthropic's prices are a table kept by hand.** Show "prices as of 3 November 2026" beside the limit, and warn before the run for a model not in the table. **Done 18 Nov:** Settings → AI model says "Priced from Anthropic's list prices of 3 November 2026" for a Claude model in the table (`ANTHROPIC_PRICES_AS_OF`); one not in it is said before the run, with the price boxes to fill.

## D. Experience

Seen in the scratch copy unless marked.

- [x] **UX-1 · P1 · The window breaks at its smallest size.** At 760 × 560 (the least `main.cjs:195` allows) the side panel sits on top and takes half the window, the list of parts is cut off under its own heading, and the 3D view is off screen (the tabs start at y = 1127). DESIGN_AUDIT D7's drawer is not what happens. **Fix:** under 860 px the side becomes one row ("New scan", "Parts ▾" opening the list over the page); or raise the least width to where two columns hold. **Done when:** at 760 × 560 a finished part shows its sentence, Save STEP and some of the 3D view, and another part is two clicks away. **Done 18 Nov:** under 860 px the side is one row, "New scan" and "Parts 6"; Parts opens the list, the details for the next scan and the rest over the page from the left, closed by picking a part, Esc or a click beside it. The header drops the engineer's pills there. Kept the least size at 760 px (decision 4: the one-row side).
- [x] **UX-2 · P2 · The 3D view traps the wheel.** With the pointer over the view the wheel zooms the part, so the page under it does not scroll; in Engineer at 1280 × 800 the tabs (Features, Sections, Report, Activity) are below the fold and the view fills what is left. **Fix:** size the view to what is left and keep the tab row on screen always (it sticks to the bottom, its pane opening over or under), or a bar to drag between view and tabs. **Done 18 Nov:** the view is sized to what the pane leaves (`fitViewer`, refitted as the window, a banner, a tool or the legend changes), at least 280 px, so at 1280 × 800 the tab row sits under it in both levels; where it cannot fit, the tab row sticks to the pane's foot, and picking a tab there scrolls to what it opened.
- [x] **UX-3 · P2 · The 3D view is an empty white box for about five seconds** while a part loads. Say "Loading the part…" in it, and show the part's picture until the model is there. **Done 18 Nov:** "Loading the part…" over the view with the part's own picture, after 150 ms (a quick load shows nothing).
- [x] **UX-4 · P2 · Parts cannot be told apart in the list.** Names are cut to about ten letters ("milwaukee-m1…"), and three runs of one scan look the same. The small picture is the six-view sheet squeezed into 28 px. **Fix:** the name on two lines, a second line with the date and the model, the whole name on hover; one view of the part as its picture. **Done 18 Nov:** the name whole on up to two lines (full on hover), the badge under it with the score, the date and what built it (the model's short name, or "built-in route"); the picture is the iso view alone, cropped from the six-view sheet.
- [x] **UX-5 · P2 · Simple's summary opens with the model's working notes** ("T = ±0.1 mm: the source is a CAD tessellation (noise 0)…"). In Simple, show the inferred regions and the choices first, and fold the other decisions under "Details". **Done 18 Nov:** the model's other decisions fold under "N other decisions" in Simple, open in Engineer; the inferred regions and the choices come first.
- [x] **UX-6 · P2 · read · Folders are typed, not picked.** The inbox folder and the engine's browser are plain text boxes (`index.html:476`, `:501`). Add "Browse…" in the desktop app (`dialog.showOpenDialog`, one more checked call in `preload.cjs`). **Done 18 Nov:** Settings → Inbox has "Browse…" in the desktop app (`pick-folder`, answered for the service's page only like the other calls). The engine's browser path is only shown when the service runs alone, where there is no native picker; left typed.
- [ ] **UX-7 · P2 · read · There is no help in the app.** Help holds "Save diagnostics" and "Storage" (`index.html:30-33`). A client has no README. **Add:** a short guide (how to scan for a good result, what "Good match" means, asking for a change, hints, units), "What's new" after an update (the changelog section is already at hand), About on the page, and the list of keys.
- [x] **UX-8 · P2 · read · On Windows, closing the window does not quit, by default.** The inbox is on by default, so the window hides to the tray (`tray.cjs:16`); the one notice is a notification, which Windows may not show. **Fix:** ask at the first close ("Keep running in the tray for the inbox, or quit?"), remember it, and say it in Settings → Inbox. **Done 18 Nov:** closing the window with the inbox on and nothing running asks once: keep running in the tray, or quit, with "Remember this" ticked; the answer is `ui.onClose` (ask, tray, quit), changed again in Settings → Inbox. A scan running or waiting still always keeps the app running (`tray.cjs windowCloseAction`, tested). Not tried on screen: the desktop app's own question box.
- [x] **UX-9 · P3 · Small ones.** **Done 18 Nov:** all seven: a folded Activity says "What happened, step by step"; the AI model's fields go quiet (inert) when it is off; the list is headed Parts; the tiles fit one row more often and the inbox's folder is one line, whole on hover; the consent text names the built-in runner; Settings → Back to defaults… (asked; keeps keys, the model chosen, the inbox, presets, the report's name and logo, language and level; `settings.reset`, tested); a dropped folder brings its scans and their MTL and textures, and a reload or close while a scan uploads is asked about (the desktop app asks in its own box, not tried on screen).
  - A part cut short shows one tab, "Activity", with nothing under it (Simple).
  - With "Use an AI model" off, the provider, key and model boxes stay live.
  - The list is headed "Jobs"; everything else says parts.
  - In Engineer the eight tiles take two rows, and the side's head takes 270 px before the first part.
  - The consent text names Ollama and LM Studio, not the built-in runner (`index.html:133`).
  - Settings has no "Back to defaults" (AUDIT U6 asked for it).
  - A folder cannot be dropped (an OBJ with its textures); a reload mid-upload is not asked about.
- [ ] **UX-10 · P2 · to check · Languages and access.** The nine translations were never looked at on screen for overflow, nor read by native speakers (`FEATURES.md` says so); the activity log, the Markdown report and the scan check's lines are still English. Run an accessibility checker over the main page and Settings (names of the 3D tools, contrast of the small grey text).

## E. For advanced users

Nothing here is taken away from Engineer. These add speed and reach.

- [ ] **PRO-1 · P2 · Keyboard.** Ctrl+O (add a scan), Ctrl+S (save the STEP), Ctrl+, (Settings), / (search), up and down through the list, Delete, F1 (the guide). Listed in Help. In the page (`app.js:262`) and as menu accelerators (`main.cjs` `buildMenu`).
- [ ] **PRO-2 · P2 · Several parts at once.** "Select" offers Delete only. Add: save the STEPs to a folder, build again, and a CSV of the results (name, score, rms, cost, time, model) for a shop's records.
- [ ] **PRO-3 · P3 · Settings and presets that move.** Export and import, keys left out: a shop sets up one computer and copies it to the rest.
- [ ] **PRO-4 · P3 · Updates.** "Check for updates…" in the Help menu, and a beta channel (`updates.cjs` already orders pre-release versions).
- [x] **PRO-5 · P3 · A command when a part finishes.** A program of the person's choice run with the part's folder, for their own post-processing. Off by default; set in the desktop app only, never from the page. **Done 22 Nov:** File → Run a program when a part finishes… (a native file dialog), kept in `on-finish.json` beside the desktop's own settings, out of the service's reach; run once per finish with the part's folder, job id, status and name, as arguments and `SCAN2CAD_*` variables, a batch file through cmd and a PowerShell script through PowerShell (`desktop/finishcmd.cjs`, `finishcmd.test.js`). The inbox can also copy each part to a results folder (Settings → Inbox).
- [ ] **PRO-6 · P3 · Carried over.** STEP as AP242 or in inches (AUDIT F14, the engine's side); bars bent in more than one plane (Q5).

## F. Release and build

- [ ] **REL-1 · P1 · read · Switch the updates on.** `desktop/update-keys.json:3`: `"feed": ""`. Both public keys are in; with no address the app checks nothing. **To do:** choose the host (decision 1 below), set `feed`, publish 0.8.0's installers with a signed `latest.json`, then prove it once: install 0.8.0, publish 0.8.1, watch Windows and the AppImage take it (`docs/updates.md`).
- [x] **REL-2 · P1 · to check · 0.8.0 has no tag.** The tags stop at `v0.7.0`. Tag it and make its release when it is built. **Done 18 Nov:** by the release session meanwhile: `v0.8.0` and `v0.8.1` are tagged and released.
- [x] **REL-3 · P2 · read · Installers can be built from any commit.** `.github/workflows/installers.yml` runs by hand on any ref. **Fix:** build from a `v*` tag on `main` only; publish SHA-256 sums beside the installers; add a build attestation and an SBOM (AUDIT L11's last line; neither needs the code-signing certificate). **Done 18 Nov:** the workflow first checks the ref: `main`, or a `v<version>` tag that is on `main` and names the version in `desktop/package.json` (which must match `server/package.json`); anything else fails before a build. It writes CycloneDX SBOMs from the lockfiles (the service, the engine's agent server, the shell with Electron) and ends with a draft release holding the installers, `SHA256SUMS.txt`, the SBOMs and the update manifest, the CHANGELOG section as notes (a published release of that version is left alone). Not done: a build attestation (GitHub offers it for private repositories on Enterprise only). Not yet run on GitHub.
- [x] **REL-4 · P2 · read · No installer is ever started in CI.** The workflow builds and uploads. A file missing from the package (as `node_modules` once was) is found by a client. **Fix:** after the build, start the unpacked app with `--hidden` and scratch folders, wait for `control.json`, run the sample part through the built-in route with `scan2cad`, check a STEP came out, quit. **Done 18 Nov:** `scripts/smoke-app.mjs` starts the unpacked build through its own command line (`scan2cad.cmd`, `scan2cad`) in folders and ports of its own, runs the sample plate through the built-in route, checks a STEP and an STL came out and that the app closed; on failure it prints the app's and the job's logs, and CI keeps its folders. In the workflow after each build (Linux under `xvfb-run`). Run locally on a fresh 0.8.1 Windows build, beside the installed app: passed in 81 s.

## G. Tests and structure

- [x] **QA-1 · P2 · read · The page has no test.** 85 test files, all for the service and the shell's decisions; `app.js` (2,901 lines), `choices.js` and `setup.js` are tried by hand. **Fix:** a small browser test through the service's own Chrome host (`browser.js`), on fixture jobs: first run, Settings saved, a finished part opened, the level switched, the sizes of UX-1 and UX-2 asserted, no console error, no CSP refusal. One file, run in the `engine` CI job, not on every local run. **Done 18 Nov:** `server/test/window.test.js` drives headless Chrome over its DevTools pipe (`browser.js` `PipeCdp`, which now passes events on) on made-up parts: first run, a finished part at 1280 × 800 and 760 × 560 in both levels, the list, the summary, Settings saved, no script error or policy refusal, no id used twice. It runs where `SCANLOCAL_UI_TEST=1` (added to the `engine` job in `tests.yml`) and is skipped in a plain `npm test`. It failed five of its seven checks before the fixes below. It already caught one bug of this phase: the loading picture took the Picture button's id.
- [ ] **QA-2 · P2 · read · Split `app.js`.** DESIGN_AUDIT step 4 left the 3D tools inside it. Move them out (`tools/axes.js`, `hints.js`, `prepare.js`, `measure.js`), then Settings, then the jobs list, each behind the state they share. QA-1 first, so the move is checked.
- [ ] **QA-3 · P3 · Types.** `tsc --checkJs --noEmit` over `settings.js`, `jobs.js`, `service.js` and `desktop/*.cjs`, with the JSDoc they already carry; a CI step that warns.

---

## The plan

Work on `dev`, stage only the files of each step, and run only the tests a step touches. Steps inside a phase do not depend on each other unless said.

### Phase 1 · Close the hole and the broken downloads (about 2 days) — done 18 Nov, but for step 4 (the contact address)
1. SEC-1, with its three tests. Check the page and the command line after.
2. BUG-1, then BUG-2 in the same change.
3. SEC-2.
4. SEC-5 (needs the address: decision 2).
- **Done when:** the cross-port request is refused, a part named in Japanese and one in German download under their own names, and a changed address asks for the key again.

### Phase 2 · Make a release that can reach clients (2 to 3 days, some of it waiting on you) — done 18 Nov but for REL-1, which waits on decision 1 (where updates come from)
1. REL-1: the host, the feed's address, a signed manifest, one real update from 0.8.0 to the next.
2. REL-3 and REL-4 in the installers workflow.
3. REL-2, and BUG-3 (the uninstaller) so the first public installer already cleans up.
- **Done when:** an installed copy updates itself from the feed, and the workflow refuses to build from anything but a tag.

### Phase 3 · The window (4 to 5 days) — done 18 Nov
1. QA-1 first: the browser test, with the sizes it should hold failing today.
2. UX-1, UX-2, UX-3 (the frame and the view).
3. UX-4, UX-5 (the list and the summary).
4. UX-6, UX-8 (folders, closing), then UX-9's small ones.
- Wording changes go through all ten locale files: batch them per step (`server/scripts/i18n-extract.mjs`).
- **Done when:** QA-1 passes at 760 × 560, 1280 × 800 and in both levels.

### Phase 4 · Money (2 days, plus one paid test) — done 18 Nov
1. COST-1 (the note before the run, then the price fields, then the token limit).
2. COST-3 and COST-4.
3. COST-2, once you agree to the cost of two test runs.

### Phase 5 · The AI model's fence (2 days)
1. SEC-3 and SEC-4 together, with the engine built.
2. SEC-6's list.

### Phase 6 · Help and the advanced user (4 to 5 days)
1. UX-7 (the guide, What's new, About).
2. PRO-1, PRO-2.
3. PRO-3, PRO-4, PRO-5 as wanted.

### Phase 7 · Housekeeping (as time allows)
QA-2, QA-3, BUG-4, BUG-5, BUG-6, BUG-7, UX-10.

Phases 1 and 2 are what a client needs. Phases 3 and 4 are what a client notices. Phase 5 can move ahead of 3 if clients will run models you do not choose for them.

---

## On hold, by your decision

Not planned here; listed so the picture is whole.
- Licensing and code signing: AUDIT L1 to L7, L9 to L11 (`docs/licensing-plan.md`).
- IGES export (the engine's kernel).
- The macOS build (AUDIT F10).

## Decisions for you

1. **Where the updates come from** (REL-1): a host of your own, or the private repository's releases behind a small proxy. Nothing ships to clients without it.
2. **The security contact** (SEC-5): the address clients write to.
3. **The inbox by default** (COST-3, UX-8): on, as now, with the questions this plan adds; or off until the person switches it on. Off is the safer default for a paid model.
4. **The least window size** (UX-1): keep 760 px and build the one-row side, or raise it to about 900 px. Raising it is an hour; the one-row side is a day.
5. **COST-2's test** costs two runs of one part (about $1.50 at the bracket's last price): go ahead or not.
