<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Licensing plan and the clients' privacy note

> **23 December 2026: the licence changed.** Scan2CAD Local is now under the GNU AGPL-3.0-only, with commercial licences for those the AGPL does not suit (`LICENSE`, `COMMERCIAL.md`). This plan was written for a proprietary app and is not yet reworked. What changes: anyone who has the app under the AGPL may take a licence check out of their copy and pass that copy on, so decisions 1 to 8 (the licence file, its checks, activation, hardening, the trial, the leak id) need a fresh look before any of it is built, and "proprietary" below reads as it stood then. The engine's section (9), the privacy note (10) and the keys (11) stand.

Written 17 November 2026 against `dev`, from `AUDIT.md` section C (L1–L12). Nothing here is built yet. It is a plan to decide from. I am not a lawyer: where the law matters, this names what to ask one (section 9).

**What this covers:** the licence (L2–L7, with L1, L8 and L11 where they touch it), the AGPL engine, the order of work, and a draft of the privacy text clients read in the app (L10), checked against the code.

---

## The decisions, with my recommendations

Answer by number ("1 yes, 2 b, …"). Each one is explained further down.

1. **Licence file.** A signed JSON file: licence id, customer, edition, issued, expires, updates until, seats, plus an Ed25519 signature checked offline. You issue it with a small script of your own. **Recommend: yes, as described in section 1.**
2. **What kind of licence you sell.** (a) A yearly term that stops at expiry, or (b) a perpetual licence with a year of updates. **Recommend: (a) a yearly term** for the first clients. It is simpler to explain and gives you renewals. The file has an "updates until" field from day one, so (b) can be offered later with no change to the app.
3. **When a licence fails or expires.** **Recommend: read-only, never locked out.** After 30 days of warnings, no new job can start. Everything already made can still be opened, read, re-exported and deleted. A job already running finishes. A broken or missing file means the licence screen plus the built-in sample part, nothing worse.
4. **Where it's checked.** **Recommend: three places.** When the app starts (main process), before a job starts (`JobStore.start`), and at export (`finishPart`). Never in the page alone, and never in the engine.
5. **Activation and seat counts.** None, a server of your own, or a service. **Recommend: no activation for the first sales.** Write the seat count in the licence and the contract, and trace leaks by the licence id (decision 8). If shared copies turn out to be a real problem, add Keygen later: it has a free tier and supports offline licences. Rule out Lemon Squeezy: it closes on 31 March 2027.
6. **Making it hard to cut out.** **Recommend:** bundle and minify the service into the asar, turn on the asar-integrity fuses, turn off run-as-Node (it needs the engine moved to `utilityProcess` first), and sign the installers. **Don't spend on** V8 bytecode, commercial obfuscators or anti-debugging tricks.
7. **Trial.** (a) A free mode limited by part count, (b) a mark on the outputs, or (c) trial licence files you issue. **Recommend: (c) plus (b).** A 30-day trial licence that you send on request, with every output marked "Trial". With no licence at all, the app runs only the built-in sample part.
8. **Tracing a leak.** **Recommend: yes.** Put the licence id (not the customer's name) in the STEP header, the report and the inspection PDF, and say so in the terms.
9. **The AGPL engine.** **Recommend: keep what is already built** (the source zip in every installer, the pinned commit, the licence text, the Help notice). Add four things: the AGPL text shown or linked on the installer's licence page; the engine left out of every licence and integrity check; a rule never to delete a commit that shipped; and an hour with a lawyer, using the questions in section 9.
10. **Privacy note.** **Recommend: the draft in section 10**, shown in Settings and in the consent step. Fix first the three code gaps that it would otherwise state wrongly (section 11): the diagnostics button, deleting for good, and the engine's recovery copies.
11. **Signing keys (L11).** **Recommend:** keep the licence-signing key off the development computer, as an encrypted file in your password manager plus one offline backup. Build a second, spare public key into the app now, so a leaked key can be replaced without reissuing every app.
12. **Order of work.** **Recommend: the "before the first sale" list in section 8** (signed installers, licence file and checks, licence screen, trial, leak id, privacy note, EULA, lawyer). Leave activation, the asar hardening and signed updates until after it.

---

## 0. What is true today

- There is no licence check of any kind. Anyone with the installer can run it.
- The service ships as plain readable JavaScript in `resources/server` (`desktop/electron-builder.yml`). Any check placed there can be deleted with a text editor until section 5 is done.
- Nothing in the app contacts you. There is no telemetry or crash reporter in `server/src` or `desktop/*.cjs`. That is worth keeping: it is a selling point, and every choice below keeps it unless you choose activation.
- The one exception is the update check (F1, since 17 Nov; `docs/updates.md`). It asks your release address for one signed file at start and once a day, and sends nothing about the client. Settings → Updates shows it, and the client can turn it off there. It checks nothing until you build in your public key.
- Banana Scan's AGPL obligations are mostly met already (section 7).

Said plainly, as in the audit: no copy protection in a desktop JavaScript app stops someone determined. What a licence can do is stop casual copying, tie each copy to a customer, end a licence, and make a leak traceable. The contract and your updates do the rest.

---

## 1. The licence file (L2)

### What goes in it

```json
{
  "v": 1,
  "id": "S2C-2026-0001",
  "customer": "Example Machining Ltd",
  "edition": "standard",
  "issued": "2026-12-01",
  "expires": "2027-12-01",
  "updatesUntil": "2027-12-01",
  "seats": 2,
  "features": [],
  "note": ""
}
```

- **id**: short and unique, so you can read it off a STEP header over the phone. You keep a list of which id went to whom. The id goes into outputs, the customer's name never does.
- **customer**: shown on the licence screen, so the client sees it is theirs. That alone discourages passing it on.
- **edition**: `standard`, `trial`, or later others. `features` is there so a future edition needs no new format.
- **expires**: the date it stops starting new jobs (decision 3). Leave it empty for a perpetual licence.
- **updatesUntil**: the last release date this licence runs. A release built after that date asks for a renewed licence, and older releases keep working. It is unused if you sell yearly terms, but costs nothing to have.
- **seats**: how many computers the contract allows. Without activation (decision 5), the app shows it but can't count it. That is fine for the first clients: the contract counts.

### The signature

- You make an **Ed25519** key pair once. The private key signs, the public key checks. Ed25519 is built into Node (`node:crypto`), with no dependency and no server.
- The file the client gets is the JSON plus its signature, for example `licence.s2c` holding `{ "licence": {…}, "sig": "<base64>" }`. Signing the exact bytes of the `licence` text avoids JSON-ordering problems.
- The app carries **two public keys**: the one in use and a spare (decision 11). A licence signed by either is accepted. If the private key ever leaks, you sign with the spare, ship a release that drops the old key, and reissue licences.
- **Offline:** the check needs nothing but the file, so it works on an air-gapped shop floor, and "nothing leaves this computer" stays true.
- **Clock set back:** the app stores the latest date it has seen. If the clock goes earlier than that, it uses the stored date (L6). This is a deterrent, not a lock.

### How you issue one

A script of your own, kept **out of the shipped app**: in a private folder or repository, never under `server/` or `desktop/`.

- `issue-licence --customer "…" --edition standard --expires 2027-12-01 --seats 2` reads the private key, asks for its passphrase, writes `S2C-2026-0001.s2c`, and adds a line to your register (a CSV is fine).
- About 60 lines with `node:crypto`. A second command, `verify-licence <file>`, checks a file a client sends back.
- You email the file. The client opens it from the licence screen (section 6), or double-clicks it once the installer registers `.s2c`.

---

## 2. Where it's checked, and what happens when it fails (L3)

### Where

| Place | What it does | Why there |
|---|---|---|
| Desktop main process, at start (`desktop/main.cjs`) | Reads and verifies the file, and passes the state to the service | Shows the licence screen before anything else |
| Service, before a job starts (`JobStore.start` in `server/src/jobs.js`) | Refuses a new job without a valid licence, and writes the licence id into the job | That is where the work, and the model's cost, starts |
| Service, at export (`finishPart` in `server/src/pipeline.js`) | Checks again, and writes the id into the outputs (section 6) | One removed check no longer unlocks everything |
| **Not** in the engine (`resources/engine`) | Nothing | AGPL: section 7 |
| **Not** in the page alone (`server/public/app.js`) | The page only shows the state | Deleting one line of UI must not be a crack |

Keep one shared `licence.js` module in the service that both the main process and the service use, with tests: a good file, a changed byte, a wrong key, the spare key, an expired file, and a clock set back.

### When it fails or expires

Recommended (decision 3):

- **30 days before expiry:** a quiet notice on the home screen, once a day.
- **After expiry:** 30 days' grace with a visible warning, then **read-only**. No new jobs can start. Everything already made can still be opened, viewed, exported again, zipped and deleted. The files are the client's, and they sit in `Documents/Scan2CAD` anyway.
- **A job running when the licence expires finishes.** The model run is already paid for, and cutting it off loses the client's money and goodwill. The export check passes if the licence was valid when the job started.
- **No file, or a broken one:** the licence screen, plus the built-in sample part (`/api/sample`) so the app can still be tried.
- **Never** delete, encrypt or hide a client's results, and never stop the app from opening. A client who can't open last month's parts calls a lawyer, not you.

---

## 3. Activation and seat counts (L4)

Activation means the app tells a server "licence X is on computer Y" and gets back a signed token, so you can count seats and end a licence early. It is the one choice that makes the app contact you.

| Option | Cost (public, read 17 Nov 2026) | Offline clients | Notes |
|---|---|---|---|
| **None** (licence file only) | Nothing | Work as they do today | Seats are counted by the contract, and leaks are traced by the id. **Recommended to start.** |
| **A small server of your own** (one endpoint plus a database, e.g. a serverless function) | A few dollars a month to host. The real cost is your time: uptime, security, backups | Need a grace period (14 days) and a way to activate offline (they send you a request file, you send back a token) | Full control, but you run it for years |
| **Keygen** (keygen.sh) | Free Dev tier up to 100 active licensed users. Paid tiers are priced on a slider that didn't show in the fetched page: check it. Free self-hosted edition (CE). No percentage of sales | "Offline licences" on every tier. "Relay" for air-gapped machines | The best fit if you add activation. Its signed licence files work like section 1 |
| **Cryptlex** (cryptlex.com) | Starter $100/month (1,000 active activations), Growth $300, Business $600. 30-day trial, no refunds | Offline activation from Starter up | Comes with its own SDK (a native library) to ship. Dearer for a handful of clients |
| **Lemon Squeezy** | 5% + 50¢ a sale | No offline licensing shown | **Not accepting new sign-ups, and closing on 31 March 2027.** Rule it out |
| **Paddle** | 5% + 50¢ a sale, no monthly fee | Its pricing page shows no licence keys | A way to **take payment and handle sales tax and VAT** (it is the merchant of record), not a licensing system. If you sell online to many countries, pair it with section 1's files or with Keygen |

If you add activation later:
- Send only the licence id, a **hash** of the computer's id (Windows' `MachineGuid` hashed with the licence id, never the raw value), and the app's version. Nothing about scans, parts or the model.
- Check again every few days, with a **14-day grace** period when offline. A failed check never stops a job that is already running.
- Add "Release this computer" to the licence screen, so a client can move a seat.
- Add one line to the privacy note (section 10).

---

## 4. Making it hard to cut out (L5): what's worth it

Honestly: someone who knows Electron can remove any check in an afternoon, whatever you do. The aim is that a casual user can't, a copy someone did crack is clearly altered, and the effort doesn't make your support worse.

**Worth doing:**
- **Bundle and minify the service** into the asar (esbuild, one file), so it is no longer loose `.js` beside the app. Keep source maps out of the installer, but keep them yourself so you can read a client's stack trace. **Banana Scan stays as it is:** plain files with their source.
- **Turn on the fuses** `EnableEmbeddedAsarIntegrityValidation` and `OnlyLoadAppFromAsar`. A changed asar then refuses to load. Test that the engine, which lives outside the asar, still starts.
- **Turn off run-as-Node.** Two changes come first: start the engine's agent server with `utilityProcess` (`server/src/engine.js`), and give the `scan2cad` command a mode of the app itself (`desktop/build/scan2cad.cmd`). Until then, anyone can run the app's executable as plain Node.
- **Sign the installers (L1).** A cracked copy no longer carries your signature, which matters if it ever comes to a dispute, and it protects clients from a tampered download.
- **Developer tools off in the shipped build:** already done (S13).

**Not worth it:**
- **V8 bytecode (bytenode).** It slows a reader down a little, can break with each Electron upgrade, and makes clients' crash reports unreadable.
- **Commercial obfuscators.** The code gets slower and harder for you to support, and it still gets cracked.
- **Anti-debugging, detecting virtual machines, "phone home or stop".** These annoy honest clients (shop floors run virtual machines and go offline) and stop nobody else.
- **Anything that touches the engine.** That is an AGPL problem (section 7).

---

## 5. Trial and the licence screen (L6)

### Trial (decision 7)

| Option | For | Against |
|---|---|---|
| (a) Free mode limited to N parts | Nothing to issue | The count lives in a file the client can delete. It has to be built as a second code path, and you don't learn who is trying it |
| (b) Every output marked "Trial" | Honest, and the parts can't be used in production | Alone, it is still free use |
| **(c) Trial licence files you issue** | Uses section 1's code path with `edition: "trial"` and `expires` 30 days out. You learn who is evaluating. It can't be reset by deleting a file | You have to answer each request (by hand at first) |

**Recommended: (c) with (b).** A trial licence runs the full app for 30 days, and every report, inspection PDF and STEP header says **"Trial licence, not for production use"**. With no licence at all, the app opens and runs only the built-in sample part, so a curious download still shows what it does.

### The licence screen

In Settings, and shown at start when there is no valid licence:
- **Open licence file…** (and drag and drop, and double-click on `.s2c`).
- **State:** licence id, customer, edition, expiry and days left, updates until, seats. Shown as *Valid*, *Expires in N days*, *In grace until …*, *Expired: read-only*, or *Not valid* with the plain reason ("signed by someone else", "for a later version", "the file is damaged").
- **Remove licence from this computer.** Plus **Release this computer** if activation is ever added.
- A link to the terms and the privacy note.
- About 15 new strings, each in all ten locales.

---

## 6. Tracing a leak (L7)

Write the **licence id** (never the customer's name, since outputs go to the client's own customers) into:

- **The STEP file's header.** ISO 10303-21's `FILE_NAME` has an `authorization` field meant for this, for example `'Scan2CAD Local licence S2C-2026-0001'`. Banana Scan writes the STEP. The service should rewrite that one header line after export, in `finishPart`, and never change the engine to do it. Add a test that the file still opens in a CAD program.
- **The report** (`report.js`), in its footer.
- **The inspection PDF and HTML** (`inspection.js`), in the footer next to the date.
- **The job's record** (`job.json`), so a diagnostics bundle shows it too.

Say so in the terms ("outputs carry your licence number"). Then a shared copy names its source, and nobody feels spied on. A cracked copy can strip this, which is fine: it catches the common case, a licence file passed to a colleague at another company.

---

## 7. The AGPL engine

Banana Scan is AGPL-3.0, a fork of ScanRuler by another author. It can't be relicensed, and its source can never be withheld. The app's position is that it runs Banana Scan as a **separate program**: its own process, reached over MCP and a WebSocket, in a sandboxed window with no preload bridge (`desktop/engine-window.cjs`). On that basis, the app's own code can stay proprietary. A lawyer should confirm that position (section 9).

### Already done (checked in the code)

- **The pinned commit.** `engine.json` names the exact commit. Setup checks it out, and `desktop/build/after-pack.cjs` refuses to build from any other commit, or from an engine with uncommitted changes. So what ships is exactly that source.
- **The source in every installer.** `resources/engine-source.zip` is `git archive` of that commit. `resources/ENGINE-SOURCE.txt` names the commit and the public address `github.com/Uname-a/banana-scan/tree/<commit>`.
- **The licence text in the app.** `resources/engine/LICENSE` (the AGPL itself). `NOTICE.md` and `THIRD-PARTY-NOTICES.txt` list it. Help → About says Banana Scan is AGPL and where its source is, and Help → Third-party notices opens `NOTICE.md`.
- **The app's own `LICENSE`** says plainly that nothing in it limits the rights the AGPL gives in Banana Scan.

### What to add

1. **The installer's licence page.** It shows the app's `LICENSE` (`nsis.license`). *Done 21 Nov:* that file now names the path of the full AGPL text in the installed app (`resources/engine/LICENSE`) and its web address. Whether to show the EULA and the AGPL as two pages instead is a question for the lawyer.
2. **Never cover the engine with a check.** Keep `resources/engine` out of asar integrity, out of the licence check and out of any hash check. A client may change or replace Banana Scan and the app keeps working with it. At most, the diagnostics bundle notes "engine differs from the pinned commit" for support. It never refuses.
3. **Never lose a shipped commit.** The GitHub repository stays public, and every commit that shipped stays reachable (no force-push or deleting of a shipped branch). Tag each one (`app-v0.4.0`), so the address in `ENGINE-SOURCE.txt` keeps working for at least three years after the last release that used it. The zip in the installer already covers it, and this is the second route.
4. **Keep the engine's own notices.** Its copyright lines, its in-app imprint and its licence stay unchanged in the fork.
5. **If you ever run Banana Scan for clients over a network** (a hosted service, a shared server), AGPL section 13 requires offering its source to those users too. The app as it is runs only on `127.0.0.1`, so this doesn't apply today.
6. **The EULA** must not forbid what the AGPL allows for the engine: studying, changing and sharing it. The current `LICENSE` already carves it out. Keep that wording in the EULA.
7. **Keep the boundary.** The "separate program" position holds only while all of these stay true. Checked on 21 Nov against `dev` at 6342069, and true then:
   - **No engine code in the app.** Nothing under `server/` or `desktop/` imports, bundles or copies Banana Scan's code. Every file there carries the proprietary header, except vendored three.js (MIT). Code that would help in both belongs in Banana Scan, under the AGPL, reached as a tool.
   - **Public tools only.** The service and the AI model reach the engine only through tools the engine publishes to any MCP client, every one of them in the public repository. Neither reaches into the engine's internals.
   - **Nothing run in the engine's page but the consent click.** `EngineWindow.evaluate` (and `BrowserHost` in `server/src/browser.js`, when the page runs in Chrome) runs one script, which clicks the engine's own "allow agent data" button after the person has consented in the app. The engine window keeps no preload and no bridge into the app.
   - **Separate processes.** When the agent server moves to Electron's `utilityProcess` (L5), it must still run only Banana Scan's own code, started the same way.
   - **Pinned to a public commit.** `engine.json` names a commit on the public repository's history; the engine-source zip and the pin come from it. The pin on that date was afbe23a, the merge of Banana Scan PR 35 into `dev`. Tagging it is Banana Scan's owner's call (item 3).

---

## 8. Order of work

### Before the first sale (P1)

1. **Signed installers (L1).** A certificate on a hardware token or a cloud signing service, not on the development computer.
2. **The licence file, the issue script and the three checks** (sections 1 and 2), with tests. Also the spare public key and the private key's safekeeping (L11).
3. **The licence screen and trial licences** (section 5), with the "Trial" marks.
4. **The licence id in outputs** (section 6).
5. **The privacy note in the app** (section 10), after fixing the gaps in section 11 that it would otherwise state wrongly.
6. **The installer's AGPL line** (section 7, item 1) and a tag on the shipped engine commit.
7. **A lawyer's hour** (section 9): the EULA, the AGPL boundary, and the disclaimer for inferred geometry.

### Soon after (P2)

8. **Signed updates from your own release address (L8, F1).** Built 17 Nov (`docs/updates.md`). It turns on once you make the key (`scripts/make-update-key.mjs`) and choose where the feed lives. Until then, send each client a new installer by hand.
9. **Bundling the service, the asar fuses and run-as-Node off** (section 4).
10. **Releases built in CI only, from a tag, with an SBOM** (L11).

### Only if needed

11. **Activation** (section 3), if seat sharing turns out to be real.
12. **Online sales through a merchant of record** (Paddle or similar), if you sell beyond clients you invoice directly.

---

## 9. Questions for the lawyer (L9)

Take this document, `LICENSE`, `NOTICE.md` and `ENGINE-SOURCE.txt`.

**The AGPL engine**
1. Does running Banana Scan as a separate process, talking to it over MCP and a WebSocket and showing it in a sandboxed window of the same Electron app, keep the app a separate work ("aggregate") rather than a combined one? Does bundling both in one installer change that?
2. Is a zip of the exact source in the installer, plus a public repository at the pinned commit, enough as the source offer (AGPL section 6)? How long must the public copy stay up?
3. Must the installer show the full AGPL text, or is it enough to install it and name its path on the licence page?
4. May the app refuse to run, or warn, if a client changes the engine? (The plan says: never refuse.)
5. Does the fork's name, or naming the original author and their company in About, raise any trademark or endorsement question?

**The terms (EULA)**
6. A licence to use: per seat or per site, the term, what happens at expiry (read-only, results stay the client's), and moving a seat.
7. A disclaimer for **inferred geometry**: the app predicts what the scanner missed, and a client must check a part before it goes into anything that matters. How strong can it be in the countries you sell to?
8. Who is responsible for what the client sends to their own model provider (their key, their contract with that provider)?
9. Is it fine to put the licence id in outputs if the terms say so?
10. Data protection: the app sends you nothing. Does that mean you have no processor role, and does the privacy note in section 10 need anything for GDPR or another regime?

**Selling**
11. Selling to companies abroad (VAT, sales tax), whether to invoice directly or use a merchant of record, and export rules for software with encryption (it uses only standard TLS and Ed25519).

---

## 10. The privacy note (L10): draft for the app

Short, in the app's own voice, for Settings → Privacy and linked from the consent step. Square brackets mark a line that depends on a choice or a fix.

> **Your data**
>
> **We receive nothing.** Scan2CAD Local has no account, no telemetry and no crash reporting. Nothing about you, your scans or your parts is sent to us.
>
> **Updates.** At start and once a day, the app asks the update address shown in Settings → Updates for one small file, the list of the newest version. That server sees your computer's internet address, as any web page does, and nothing else. Every update is signed by us and checked before it installs, and it never installs while a scan runs. You can turn the check off in Settings → Updates. [If activation is added: "To check your licence, the app sends us your licence number, a scrambled id of this computer and the app's version every few days. Never anything about your scans."]
>
> **Your scans and parts stay on this computer.** Jobs are kept in Documents › Scan2CAD. Banana Scan, the engine that measures and models the part, runs on this computer.
>
> **What goes to your AI model's provider.** When you use a cloud provider (OpenRouter, Anthropic, OpenAI, Google, DeepSeek, xAI, Mistral, Groq, or an address you entered), it receives what the model reads: measurements, reports, pictures of the part, file and part names, and what you give with a scan: its description, your hints, and your photos of the part. A photo is sent made smaller, without the place, time and camera recorded in its file, and without its file's name. That provider's own terms decide what it keeps and for how long. We can't delete anything from it. Don't process parts you may not share with that provider.
>
> **A model on this computer sends nothing out.** The built-in model, and Ollama or LM Studio on this computer, run here: your part never leaves it. Downloading a built-in model fetches it once from Hugging Face, which sees which model and your internet address, nothing about your parts. [Ollama's "cloud" models run on Ollama's servers: they count as a cloud provider.]
>
> **Your API keys.** Stored encrypted by your system's secure store (Windows' DPAPI, the macOS Keychain, or the Linux keyring), so only your account on this computer can read them. Where there is no secure store, Settings says so and the key is kept in a settings file only your account can read. A key is sent only to its own provider, and never over an unencrypted connection off this computer.
>
> **Logs.** Each job keeps a log and a record of what the model was told and said (measurements, its notes, the pictures it looked at) inside the job's folder. Photos you give are kept there too, with the place, time and camera taken out, and are deleted with the job. The app keeps its own log beside its settings, rotated at a few megabytes. Logs never hold your keys.
>
> **Diagnostics.** "Save diagnostics" puts a job's log, record, pictures (you can leave them out), the app's logs, versions, hardware and settings into one zip on your computer, for you to send to support if you choose. Every key and token is taken out and your user folder is written as `~`. Your own photos of the part aren't in it unless you choose "Save diagnostics with your photos". Your part's files (scans, STEP, STL) aren't included, only their names and sizes. The app never sends it anywhere by itself.
>
> **Deleting a job.** Delete moves it to the trash, where Undo brings it back for a week. After that it is gone from this computer. [Once built: "Delete for good" removes it at once.] The scan file you dropped in stays where it was. What a cloud provider received follows that provider's terms.

---

## 11. Checked against the code: what holds, what doesn't yet

Every claim in section 10, with where it comes from. **Bold** marks the ones that need a fix or a decision before the note can say them.

| Claim | Holds? | Where |
|---|---|---|
| No telemetry or crash reporting | Yes | No such calls in `server/src` or `desktop/*.cjs`. The only network calls are the model provider (`llm.js`), Hugging Face model downloads (`localModels.js`), local runners on `127.0.0.1`, and the update check |
| The update check sends nothing about the client, and can be turned off | Yes | `desktop/updates.cjs` and `main.cjs`: a GET of the manifest, then of the installer. Its User-Agent is a plain `Scan2CAD-Local-Updater`, with no version. Settings → Updates has the switch and the address, and nothing is checked until a public key is built in. `server/test/updates.test.js` |
| Engine and service run on this computer | Yes | Everything listens on `127.0.0.1` (`config.js` `HOST`, `desktop/main.cjs` header) |
| What goes to the provider: measurements, reports, pictures, file names | Yes | The consent text (`locales/en.json`), and the pictures as base64 in `llm.js`. Also the person's own description and hints (`agent.js` system prompt): the note and the consent text name them |
| The person's photos go to the provider, made smaller, without place, time, camera and file name | Yes | `photos.js` `cleanPhoto` (by the file's bytes; tested in `photos.test.js`), `photopage.js` (drawn anew as a JPEG), `agent.js`. The consent text, New scan, the look at a scan, "Ask for a change" and Studio's question say it before a run. The second opinion's provider is not sent them |
| Provider learns the app's name | Small | OpenRouter receives `X-Title: scanlocal` (`llm.js:107`). Harmless, but true |
| **The consent text names only Ollama and LM Studio as local** | **Gap** | `en.json:71` predates the built-in runner. Add "the built-in model". Text change only |
| Local model sends nothing out | Yes, with a caveat | Built-in `llama-server` on `127.0.0.1` with a key per launch (`localModels.js`, `runnerKeys.js`). Ollama and LM Studio count as local by address (`providers.js` `isLocalUrl`). **Ollama's cloud models are reached through the local address but run remotely, and the app would call that "local"**: the note must say so, or the app should flag model names ending in `-cloud` |
| Model download from Hugging Face | Yes | `localModels.js:121`, pinned revisions. The UI doesn't name Hugging Face as the source: the note does |
| Keys encrypted by the system's store | Yes in the desktop app | `settings.js` vault (Electron `safeStorage`) |
| Plain-text keys where there is no store, file readable only by the user | Yes | `settings.js`, Settings says so (`en.json:514`), file `0600` (S6) |
| Keys can also come from environment variables | Yes, not in the note | `ENV_KEYS` in `settings.js`. Fine to leave out of a client note |
| Key sent only to its provider, never over plain http off this computer | Yes | S9 in `settings.js`. A changed address is warned about, not refused (`en.json:240`) |
| Job log and transcript in the job folder | Yes | `jobs.js` `log.jsonl`, `agent.js` `transcript.jsonl` and `view-*.png` pictures |
| App log rotated | Yes | `desktop/logfile.cjs` (5 MB, 3 kept), in the config folder |
| **"Save diagnostics" in the app** | **Not yet** | The bundle exists (`diagnostics.js`, `/api/jobs/<id>/diagnostics`, `/api/diagnostics`, `scan2cad diagnostics`), but **no button or menu item reaches it** in `app.js` or `desktop/main.cjs`. The note can't say "Save diagnostics" until one does. Until then, say "support may ask you to run a command" |
| Diagnostics: keys and tokens scrubbed, home folder written `~`, part files left out, pictures optional | Yes | `diagnostics.js` header and patterns, `?pictures=0`, tested in `diagnostics.test.js`. Note that **pictures are in by default**: the button should ask. The person's own photos are left out unless asked for (`?photos=1`) |
| Delete moves to trash, Undo, gone after 7 days | Yes | `jobs.js` `TRASH_DAYS = 7`, `app.js:1922` |
| **"Delete for good" now** | **Not yet** | The API has `?forever`, but the UI uses it only for a broken upload (`app.js:1836`). There is no way for a client to empty the trash at once. Add one, or drop the bracketed line |
| **Nothing else keeps a copy after delete** | **Likely not true: to check** | Banana Scan's page keeps **recovery checkpoints, with copies of the scan files**, in its browser storage (IndexedDB), up to 10 of them for up to 14 days (`engine/src/app/recoveryStorage.ts`, `useRecovery.ts`). Nothing seen turns this off in the app's hidden engine window, and deleting a job doesn't clear it. Check it in the running app. Then either clear the engine window's storage when the last job using a scan is deleted, or say in the note "the engine keeps recovery copies of recent scans for up to two weeks". Either fix is in the app, not the engine |
| Scan file dropped in stays where it was | Yes for drag-in. Inbox files: to check | The inbox (`inbox.js`) wasn't read for what it does with a file after starting a job |
| Linux spellcheck downloads | To check | The main window doesn't turn Electron's spellchecker off. On Linux, Electron fetches dictionaries from Google's servers. Windows and macOS use the system's spellchecker. Turn it off, or test |

### What contradicts the note today, in short

Looked at again on 24 December: 1 is mended (Help › Save diagnostics, and on
each part), and of 4 the built-in model is named now, the description and
hints not. The rest stands. These do not wait for licensing: they are in
`FEATURES.md`, batch 5.

1. The diagnostics bundle has no button in the app.
2. There is no way to delete a job for good at once.
3. Banana Scan's recovery checkpoints probably keep copies of scans for up to 14 days after a job is deleted.
4. The consent text doesn't name the built-in model as local, or the description and hints as sent.
5. Ollama cloud models look local to the app but aren't.
6. Possibly, on Linux, spellcheck dictionaries are fetched from Google.

---

*Prices: keygen.sh/pricing, cryptlex.com/pricing, lemonsqueezy.com/pricing and paddle.com/pricing, read 17 November 2026. Check them again before you choose. Lemon Squeezy's shutdown notice is on its pricing page.*
