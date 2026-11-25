<!-- SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary -->
# Scan2CAD Local: design audit and upgrade plan

Audit of 17 November 2026, on `dev` at `343fcb3` (version 0.4.0) with the uncommitted work in the tree (pieces merge). It covers formatting and user experience only; `AUDIT.md` covers bugs, security and licensing.

**The goal it is measured against:** easy and clutter free for a normal person, with every advanced function still there for an engineer.

**What was looked at:** all of `server/public` (`index.html`, `style.css`, `app.js`, `setup.html`, `setup.css`), read in full.

**What was run:** the service on its own (scratch folders and ports, copies of the seven jobs in Documents/Scan2CAD, nothing of yours changed), in a 1280 × 800 window, an 820 px window and dark mode. Walked: first run, the setup wizard, Settings, a finished part, a failed job, a job running, and a job waiting at the axes check (the fridge bracket STL on the built-in route).

**What was not done:** the Electron shell itself was not driven (the page is the same, the window chrome and the slicer buttons are not), no AI-model run was made, the nine other languages were not checked for overflow, and nothing was changed: this is the list and the plan.

How sure each item is: **seen** (run and looked at), **read** (followed in the code), **to check**.
Priorities: **P1** gets in a normal person's way, **P2** clutter or confusion, **P3** polish.

---

## Status, 17 November 2026

The plan below is implemented in the working tree on `dev` (not committed), except where an item is left open with a note: the freeze's cause (D22) and moving the 3D view's tools into modules of their own. The four open decisions were taken as this file recommended: one Simple | Engineer switch, Simple by default, "Good match / Close / Needs a look" as the plain words, and a local model already on the computer first when it does a part in time.

Checked in the service run alone (scratch folders, 1280 × 800, 820 px, dark mode, German): a finished part (10 controls on screen in Simple, the page not scrolling), the menus, Measure, the switch, the axes check, a failure, a full built-in-route run of the bracket, Settings and its unsaved-changes question, first run on a fresh configuration, and the setup wizard. 248 of 248 tests pass. Not checked: the Electron shell (the worker thread in the installed app, the slicer and folder entries), a run or a change with an AI model, and the eight other languages on screen.

## The short version

1. **Everything is on one long page, always.** A finished part is 3,367 px tall at 1280 × 800 (4.2 screens) with 42 controls in the job's panel. A normal person needs three of them: look at the part, save the STEP, ask for a change.
2. **The 3D view, the thing people came for, starts below the fold.** Six rows of tools sit above it (3D view, Deviation, Axes, Hints, Prepare, Measure); the view begins at y = 827 in an 800 px window.
3. **There is no level between "everything" and "nothing".** The engineer's tools (axes, hints, prepare, sections, feature tree, parameters, activity log) are good and should stay, but each is shown to everyone, at full size, at once.

The plan below keeps every function and adds one switch: **Simple** (the default) and **Engineer**.

---

## Findings

### A. First run

- [x] **D1 · P1 · The first screen speaks hardware.** The setup card's first lines are "NVIDIA GeForce RTX 5070 Ti · 16 GB · 64 GB DDR4-3600 RAM (~58 GB/s) · 14 GB for a model on the GPU, 49 GB on the CPU", a "Run models on" choice, and "GPU + experts in RAM · 64k context · ~10.4 tokens/s". Right for an engineer, a wall for anyone else. *Seen.*
- [x] **D2 · P1 · The default action is a 59 GB download.** On this computer the wizard's main button reads "Download and finish (59 GB)" for a model estimated at 29 minutes a part, while two models already on the disk are listed at 2 and 5 minutes. Whatever the right pick is, the default should be the one a person can use today, with the bigger one offered as "better, slower". *Seen; the pick itself is `localModels.js`' business.*
- [x] **D3 · P2 · Three ways into the same setup.** The card on the main page, "Open the full setup" (`setup.html`, a second window) and Settings → AI model each choose the model, with different layouts. One wizard, opened in the window, is enough. *Seen.*
- [x] **D4 · P2 · The jobs and a finished part show under the setup card** before the engine is started: 597 px of setup, then the whole app. First run should be the setup alone. *Seen.*

### B. The window

- [x] **D5 · P1 · The page scrolls as one piece.** The job list scrolls away with the page: its column ends at y = 886 and is empty for the remaining 2,500 px. To pick another job from the bottom of a part, scroll back up four screens. *Seen.*
- [x] **D6 · P2 · The drop area never shrinks.** 169 px of "Drop a scan here" stays at the top of the list when there are seven jobs under it (dropping anywhere on the window already works). *Seen.*
- [x] **D7 · P2 · Under 860 px the selected job is a screen down.** The columns stack, so the detail starts at y = 833 and the 3D view at 1,585. *Seen at 820 px.*
- [x] **D8 · P3 · The header's pills are for the developer.** "Engine ready · Banana Scan 0.11.2" and "Built-in route (no AI model)". A normal person needs to know only when something is wrong. *Seen.*
- [x] **D9 · P3 · The inbox's full path is always printed** under the drop area. *Seen.*

### C. A finished part

- [x] **D10 · P1 · No plain answer to "did it work?".** The header says "target reached", "met" or "not done", and the tiles say "99.1 % within ±0.2 mm", "0.1 mm rms deviation", "agent route", "watertight STL", "70 · $0.95 model turns". In the list, "met" stands beside 81.4 % and "not done" beside 94.8 %, which reads as backwards without knowing each job's own target. One sentence first ("Good match: 99.1 % of the scan within ±0.2 mm" / "Needs a look: 58.7 %, see the red areas"), the numbers behind it. *Seen.*
- [x] **D11 · P1 · Six files as six long chips.** The whole file name is repeated on each, and two are the app's own working files (`.bananascan`, `_prep.bananascan`) at the same weight as the STL. One button, **Save STEP**, and a "More files" menu (STL, 3MF, open in a slicer, report; working files only in Engineer). *Seen.*
- [x] **D12 · P1 · The order is the builder's, not the reader's.** Tiles, files, six tool rows, the view, legend, sections, assumptions, the feature tree (1,349 px for 17 features), pictures, the report (closed), then the activity log (open, 460 px, 172 lines of tool calls). The pictures of the part from every side, the friendliest thing on the page, are 2,800 px down. *Seen.*
- [x] **D13 · P2 · The feature tree is always open, for everyone.** Parameters, expressions (`= deck_z - 7`), sketch dimensions: an engineer's tool. "Ask for a change", the one part a normal person would use, is inside it. *Seen.*
- [x] **D14 · P2 · "Ask for a change" is greyed out with one grey line** when no AI model is set. It should say what to do, with a button to Settings. *Seen.*

### D. The 3D view's tools

- [x] **D15 · P1 · Six tool rows stacked above the view, all on at once.** Axes, Hints and Prepare are for a second run; they take three rows and four lines of help text on every finished part. One toolbar with one tool open at a time (View · Measure · Deviation · Axes · Hints · Prepare) gives the height back to the view. *Seen.*
- [x] **D16 · P2 · The Measure row is broken.** Its select is 791 px wide (the page-wide `select { width: 100% }` rule; the other rows override it, this one does not), so the row is three lines, 114 px tall. *Seen. `style.css:50`, `index.html:147`.*
- [x] **D17 · P2 · Each row carries a permanent sentence of help** ("X red · Y green · Z blue. A choice turns the view…", "Mark what the scan cannot say…"). Good text, in the wrong place: it belongs to the open tool, or a tooltip. *Seen.*
- [x] **D18 · P3 · The view is a fixed 440 px** whatever the window's size, and the part sits small in it. *Seen.*

### E. A new scan

- [x] **D19 · P2 · "Details for the next scan" mixes two kinds of question.** "What is it?" and "Is it broken?" are for everyone. Tolerance, units, spray thickness, scanner coordinates, pieces to merge and the axes check are an engineer's, and each carries a long explanation in brackets. *Seen (nine controls, eight lines of small print).*
- [x] **D20 · P3 · The details apply to "the next scan" and are then cleared,** which is easy to miss: fill them in, drop two scans, and both get them; drop one later and it gets none. Asking after the drop ("Anything to tell us about this part?") is clearer. *Read: `app.js:1168-1197`.*

### F. While a job runs, and when it fails

- [x] **D21 · P1 · A running job shows a thin bar and a log.** No steps, no time, no picture of the scan, and the right side is otherwise empty. The log prints the code's names ("▸ ingest", "▸ engine", "▸ open", "▸ inspect") while the line above it uses the translated words ("checking the scan"). *Seen.*
- [x] **D22 · P1 · The window freezes during "repairing the scan".** *Partly done 17 Nov: two causes found and fixed. `/api/state` waited on the engine's status, which queues behind a long engine call; it now gives the last status known after 1.5 s (`service.js` engineState), and the service answered within 1.7 s throughout a full run of the bracket. The marker-dot search (4.6 s of arithmetic on the bracket) runs on a worker thread (`markers.js` findMarkerDotsApart). The nine-minute repair itself did not come back: on the rerun the repair step took 9 s, so its cause is still open.* On the fridge bracket (288,582 triangles) the step ran 9 min 24 s without a log line, and for at least a minute of it the service did not answer at all (`/api/state` timed out three times at 20 s). In the window, the list highlighted one job while the panel still showed another, with nothing to say it was loading. *Seen. The cause was not traced; marker removal (`markers.js`) is the first place to look.* **24 Nov, a cause found and fixed:** with one open end of a bore among a scan's holes, each other hole was filled by a call of its own, and each call finds every hole again (the bench flange on a machine at full load: 49 holes, 105 s of its 155). The holes narrower than the bores now go in one call (`holes.js`), and the log says how long it took. The nine minutes themselves were not made to happen again.
- [x] **D23 · P1 · A failure is a raw message and "Run again".** "timeout: The Banana Scan page did not answer within 40 s; its tab may be frozen, or busy with something long." is what a client would read. It happened on the first run here, at the scan check; the second run passed the same step in 39 s, one second inside the limit. Say what happened in plain words, what to try, and keep the raw text under "Details". *Seen on the service run alone; to check in the desktop app.*
- [x] **D24 · P2 · A second run's log is appended to the first's,** so the old red "Failed" line sits in the middle of a healthy run. *Seen.*
- [x] **D25 · P2 · The axes check does not say it is waiting for you.** The badge is "check the axes", the bar stops half way, and the button that continues ("Model with these axes") is one of eight, with "Run again" at the top of the panel. The only file offered is `_prep.bananascan`. A banner ("Your turn: check the part is the right way up, then press Build") with one button would do. *Seen.*

### G. Settings

- [x] **D26 · P2 · Advanced numbers sit beside the basics.** "Turn budget (5–70)", "Effort (Claude)", "Reduce scans above (triangles)", "Thread print clearance" share the tabs with "Provider" and "API key". Five tabs, none marked advanced. *Seen.*
- [x] **D27 · P2 · What saves and what does not is uneven.** *Done 17 Nov, one exception: "Run models on" still applies at once, since the list of local models under it is planned for the device chosen.* Language and "Run models on" apply at once (language reloads the page, dropping other unsaved changes); everything else waits for Save; "Load list", "Test the model" and "Restart engine" save everything on the way; ✕ discards without a word; there is no Cancel. *Read: `app.js:1402-1446`, `:1504-1547`.*
- [x] **D28 · P3 · The dialog is 640 px wide and its first tab scrolls** (583 px of content in 480); "Load list" wraps onto two lines. *Seen.*

### H. Words

- [x] **D29 · P2 · The app's own vocabulary is shown raw:** route, agent, turns, inferred, verdict, rms, engine, pipeline, built-in route, frontier model, context, tokens. Each needs a plain word in Simple and can keep its exact one in Engineer.
- [x] **D30 · P3 · Five words for one action:** "Run again", "Rebuild with changes", "Model with these axes", "Apply and show", "Make this change". Two would do: **Build** (a full run) and **Update** (a change to a finished part).

### I. Formatting

- [x] **D31 · P2 · Nine text sizes** (11, 11.67, 12, 12.5, 13, 14, 16, 17, 18 px) with no scale behind them, and most help text at 12 px grey. Five sizes cover it: 12, 13, 14, 16, 20. *Seen.*
- [x] **D32 · P2 · No one primary action per screen.** A finished part has two filled buttons (the STEP chip, "Rebuild with changes") and eight outlined ones of equal weight. *Seen.*
- [x] **D33 · P3 · `style.css` has grown by appending:** 26 lines of rules sit above `:root`, `:root` is declared three times, and colours for hints, measures and inferred regions are written as hex in place (`#d13b3b`, `#8a5cf6`, `#d6336c`, `#d9861a`) outside the tokens, so dark mode does not adjust them. *Read.*
- [x] **D34 · P3 · Spacing is by eye:** gaps of 2, 3, 4, 6, 8, 10, 12, 14, 16, 20 px. A 4-8-12-16-24 scale would settle it. *Read.*

### J. Keyboard and dialogs

- [x] **D35 · P2 · 22 `alert()` and `confirm()` boxes.** The system's own dialogs, titled with the page's address, for errors and for every "are you sure". The app's own dialog and a message line read as one product. *Read: `app.js`.*
- [x] **D36 · P2 · The job list cannot be reached by keyboard** (plain `<li>` with a click handler), and the drop area takes focus but Enter does nothing. Settings' tabs are marked as a tab list without tab roles or the selected state. *Seen for the list; read for the rest.*

### What is already right

Worth keeping through the redesign: one accent colour and a working dark mode; dropping anywhere on the window; honest numbers (the deviation legend, "inferred", provenance on each feature); confirmations before paid or destructive steps; the measure and hint tools' wording once open; ten languages.

---

## The design: two levels

One switch in the header, **Simple | Engineer**, remembered in settings (`ui.level`), Simple by default. Nothing is removed: Engineer is today's function set, better arranged. Simple is the same app with the engineer's parts folded away, and a "More tools" link where one was folded.

| | Simple | Engineer adds |
|---|---|---|
| New scan | Drop, "What is it?", "Is it broken?" | Tolerance, units, spray, scanner coordinates, pieces, axes check |
| While it runs | Steps with a tick each, time so far, the scan in the 3D view | The activity log, turns and cost live |
| Result | One sentence, **Save STEP**, More files (STL, 3MF, slicer, report) | Tiles (rms, route, turns, cost), working files, DXF |
| 3D view | Fit, show the scan, Measure, click for deviation | Deviation tolerance and range, Inferred, Axes, Hints, Prepare |
| Under the view | What the model assumed, "Ask for a change", pictures | Features and parameters, Sections, Report, Activity (as tabs) |
| Settings | AI model (where it runs, key, model), language, inbox | Budgets, effort, second opinion, pipeline, engine, 3D view keys |
| Header | Settings; a warning only when something is wrong | Engine and model pills |

The window, both levels:

```
┌──────────────────────────────────────────────────────────────────┐
│ Scan2CAD Local                         Simple|Engineer  Settings │
├──────────────┬───────────────────────────────────────────────────┤
│ + New scan   │ bracket.stl      Good match · 99.1 % within ±0.2  │
│              │                            [Save STEP] [More ▾] ⋯ │
│ Jobs         ├───────────────────────────────────────────────────┤
│ ▸ bracket ✓  │ View · Measure · (Deviation · Axes · Hints · Prep)│
│   adapter !  │ ┌───────────────────────────────────────────────┐ │
│   gear   …   │ │                                               │ │
│              │ │              3D view, fills the height        │ │
│ (scrolls on  │ │                                               │ │
│  its own)    │ └───────────────────────────────────────────────┘ │
│              │ Summary | Ask for a change | (Features | Sections │
│              │                             | Report | Activity)  │
└──────────────┴───────────────────────────────────────────────────┘
```

Targets, to check the work against at 1280 × 800: a finished part shows its sentence, Save STEP and the whole 3D view without scrolling; Simple has at most 12 controls on that screen (42 today); the page itself never scrolls, only the list and the panel under the view.

---

## Upgrade plan

Each step stands on its own and leaves the app working. Wording changes go through all ten files in `server/public/locales` (the English text is the key, so a reworded string needs its nine translations again): batch them per step.

`app.js` has uncommitted changes from other work in this checkout. Steps 2 onward move large parts of `index.html` and `app.js`, so start them once that work is committed, on a branch of their own.

### Step 0 · Quick fixes, no redesign (about a day)
- [x] Measure row: `width: auto` on its select (D16). "Load list" on one line (D28).
- [x] Working files (`.bananascan`) out of the file chips, into "Open folder" (D11, part).
- [x] The log's stage lines use the translated stage words (D21, part); a rule between runs (D24).
- [x] Selecting a job shows "Loading…" in the panel until its detail arrives, and a late answer for a job no longer selected is dropped (D22, part). `app.js:993-998`.
- [x] The job list as buttons, Enter on the drop area opens the picker (D36).
- Done when: each is seen in the app; `npm test` in `server` passes.

### Step 1 · Foundations: tokens and the frame
- [x] `style.css` reordered: tokens first, one `:root`, a type scale (12/13/14/16/20), a spacing scale, the stray hex colours as tokens with dark values (D31, D33, D34).
- [x] The frame: header fixed, the job list and the job panel each scroll on their own, the page does not (D5). Drop area collapses to a "+ New scan" button once there are jobs (D6). Under 860 px the list becomes a drawer (D7).
- Done when: at 1280 × 800 and 820 × 800 the list stays in reach from anywhere in a job.

### Step 2 · The level switch
- [x] `ui.level` in settings (`simple` by default), the switch in the header, `data-level` on `<body>`, and one CSS rule that hides `.eng` in Simple. Mark today's engineer-only parts with it as a first pass: the tiles beyond the first, Axes/Hints/Prepare rows, the tree's parameters and features, Sections, the log, the advanced fields of "Details for the next scan" (D13, D19).
- [x] Where something is hidden, a "More tools" link that switches the level.
- Done when: Simple on a finished part shows the view, the files, assumptions, Ask for a change and the pictures, and nothing else; Engineer shows everything it does today.

### Step 3 · The result
- [x] The sentence (D10): from `result.status`, `withinT` and `T`, in three plain forms (good match / close, check these areas / needs a look), the exact status word beside it in Engineer.
- [x] **Save STEP** as the one primary button, "More files" as a menu, Run again and Delete in a "⋯" menu (D11, D32).
- [x] The 3D view directly under the header and sized to the window (D12, D18); the rest as tabs under it: Summary (assumptions, scan checks, pictures) · Ask for a change · Features · Sections · Report · Activity.
- [x] "Ask for a change" with no model: a sentence and a "Choose a model" button (D14).
- Done when: the 1280 × 800 targets above hold.

### Step 4 · The 3D view's toolbar
- [x] One row of tool buttons; the open tool's controls and its help in one strip under it; Esc closes the tool (D15, D17).
- [ ] Each tool's code moves out of `app.js` into its own module (`tools/axes.js`, `hints.js`, `prepare.js`, `measure.js`). *Not done: the tools share the viewer and the job shown with the rest of `app.js`. Only the dialogs and menus moved out (`public/ui.js`).*
- Done when: no tool row is visible until its button is pressed, and every tool does what it does today (axes preview, hint placing, the box preview, the three measurements).

### Step 5 · Running, waiting, failing
- [x] Steps as a list with ticks and the time so far; the scan in the 3D view as soon as it is opened; the log under "Details" in Simple (D21).
- [x] The axes check as a banner with one button, "Run again" out of the way (D25).
- [x] Failures: a table from known errors to a plain sentence and a next step; the raw message under "Details" (D23).
- [x] The freeze in the repair step traced and fixed, with a log line per sub-step (D22). *See D22. Log lines added where marker dots and holes start; the other repairs (`pipeline.js`) were left alone.*
- Done when: the fridge bracket run keeps the window answering throughout, and each of its states says what is happening and what the person can do.

### Step 6 · First run and Settings
- [x] One wizard in the main window, three plain choices (on this computer / a cloud provider / not now), the consent as its own short step, the hardware line and "Run models on" under "Details" (D1, D3, D4). The pick shown first is one that is usable now (D2).
- [x] Settings in two groups: the basics, and "Advanced" (Engineer only). Every field applies on Save; Close with unsaved changes asks; Test and Load list no longer save unasked (D26, D27).
- [x] The header's pills in Engineer only; in Simple, a warning chip when the engine is off or the key is missing (D8).
- Done when: a fresh config folder goes from first start to a dropped scan in three screens, none naming a GPU.

### Step 7 · Words and dialogs
- [x] A word list (D29, D30): plain and exact form for each term, applied across `index.html`, `app.js`, `setup.html`, then the nine translations in one pass.
- [x] `alert` and `confirm` replaced by the app's own dialog and a message line (D35).
- Done when: no system dialog appears anywhere, and after `scripts/i18n-extract.mjs` the locale test in `npm test` passes (the catalogue up to date, every language with every text).

### Order and size
Steps 0 and 1 are safe to do now. Steps 2 to 4 are the redesign proper and give most of the result; 5 to 7 finish it. Roughly: 0 one day, 1 two days, 2 one day, 3 and 4 two to three days each, 5 two days plus the freeze, 6 two days, 7 two days including translations.

## Decisions for you

1. **One switch, or reveal-as-you-go?** The plan uses one header switch (Simple | Engineer). The other way is no switch and a "Show more" on each section. The switch is easier to explain to a client and to support.
2. **Default for clients:** Simple, as planned here, or set per installer?
3. **Status words:** "met / target reached / not done" stay in Engineer; are "Good match / Close / Needs a look" the right plain forms for clients?
4. **Local model default (D2):** prefer the model already on the computer, or keep recommending the strongest one that fits?
