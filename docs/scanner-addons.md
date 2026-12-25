# Scanner add-ons: adding a brand

The app takes scans straight from a scanner maker's own program through an
**add-on**: Revopoint (Revo Scan 6) is the first. Each brand is its own
add-on, off until someone switches it on in Settings › Add-ons. Nearly all
of the work is shared, so a new brand needs only a reader for its program's
projects.

## What the core gives every brand

All of it is in `server/src/capture/`, and none of it names a brand:

| Part | File | What it does |
| --- | --- | --- |
| The registry | `addons.js` | The list of brands (`BRANDS`), each checked at start by `checkBrand`. Each brand's defaults: `addons.<id>` off, `scanners.<id>` = `{ watch: true, folder: '' }`. |
| Watching | `watch.js` | `ProjectWatch` looks at the projects folder every 3 s and reads only each project's stamp file's time. A project is read again only when its stamp changes. A new scan is offered once its file has held still for 4 s. What is there at the first look is listed but not offered. |
| The bridge | `bridge.js` | The routes, the window's list (newest first, across every brand switched on), the take into a job (after a disk check), the calibration tie and the `scan-landed` message. |
| The record | `capture.js` | `keptCapture`: what a job keeps of its scan, every field checked. `scannerKey(brand, serial)`: the scanner as a one-way key. `inside(dir, rel)`: refuses any path that leads out of a project. |
| Report words | `words.js` | "Scanned with …" in the part's report and the cleanup's, in the report's language. The brand adds only its own mode name and its program's settings. |
| Its program | `program.js` | Finds a maker's program in Windows' list of installed programs, else its default folder, tells whether it is running, and starts it as a person would. The bridge's "Scan with …" waits for its next scan and brings the window forward, or takes the scan straight in (`scanners.<id>.go`). Pressed whole (Simple), any scan is taken straight in and cleaned before it is modelled. |
| Fusion | `fuse.js`, `compute.js` | The app's own fusion from saved frames, on the processor or the graphics card. Used only when the brand gives `openFrames`. |
| Mending | `mend.js` | The frames checked against each other before they are fused again (CAPTURE.md Y71): frames placed wrongly, or of nothing, proposed as steps to place again or leave out. The bridge keeps each project's check (`POST /api/scanners/<brand>/check`) and fuses by the steps the take names (`fuse.mend`). Used only when the brand gives `openFrames`. |
| Frames by hand | `byhand.js` | Frames left out or put back by hand (CAPTURE.md Y119), on top of the check's steps. The check gives the scanner's path; the window (`public/app/frameview.js`) picks frames on it or by number. The bridge keeps each project's choice in the app's data (`frames-by-hand.json`, `GET` and `POST /api/scanners/<brand>/hand`), and every fusion of the project takes it. It names frames by id, so the ids must stay the same between openings. Used only when the brand gives `openFrames`. |
| Several in a row | `takeline.js` | Scans taken one after another (CAPTURE.md Y83): a line for each brand, each scan copied or fused once the one before it is. Fed by a wait kept for every next scan (`scan/keep`) and by scans given at once (`take` with `each`). |
| By a measuring plan | `bridge.js`, `../plans.js` | Checked with nothing clicked (CAPTURE.md Y49, Y16). `plan` in a take's or a wait's details: the plan has the CAD part, so the scan goes straight in, whatever kind lands first. With no wait, a scan whose project has the name kept with a plan (`scanName`: "Bracket", "Bracket 2") is measured by it. While that plan takes no scan (it stopped, or its last part is still being measured) one of several is put off: `held` in the brand's status, `putOff` in the `scan-landed` message. |

The window side is shared too:

- `public/app/scanners.js` draws the list above the parts, with "Clean it", "Model it" and "Inspect it".
- `public/app/settings.js` draws one block per brand in Settings › Add-ons from `state.scanners`: the switch, "Show {program}'s new scans", the folder and Browse.
- `public/calibration.js` shows a calibration tied to a scanner and offers "Forget the scanner".

Routes (`bridge.js`):

```
GET  /api/scanners                          { addons: [each brand's status], scans: [the scans of the brands switched on] }
GET  /api/scanners/compute                  what fusion runs on: { compute, card, why }
GET  /api/scanners/<id>/preview/<project>   the project's picture (only one the watcher has read)
POST /api/scanners/<id>/take                { project, rel, start, ...a dropped scan's details } → the job
POST /api/scanners/<id>/take                { pieces: [{ project, rel }], ... } → one job of two to eight scans, the pieces of one part
POST /api/scanners/<id>/take                { each: [{ project, rel }], ... } → { inLine }: a job of its own for each, one after another
POST /api/scanners/<id>/scan                { details, whole } → its program started (unless open) and its next scan waited for
POST /api/scanners/<id>/scan                { addTo: <a finished part's job> } → its next scan added to that part
POST /api/scanners/<id>/scan/keep           the wait made one for every next scan, until stopped
POST /api/scanners/<id>/scan/stop           the waiting stopped
```

While a brand is off, its routes answer 403 and the window shows nothing of it.

## What a brand gives

Each brand lives in `server/src/capture/brands/<id>/`. Its `index.js` exports one object as its default (the `Brand` typedef in `addons.js`):

| Field | What it is |
| --- | --- |
| `id` | Lower-case letters, digits and dashes (`BRAND_ID`). It is the settings key, a capture's `from`, the route segment and part of the scanner key. Never change it once released. |
| `name` | The add-on's name in Settings, marked for translation: `mark('Revopoint scanner')`. |
| `software` | The maker's program as it names itself, not translated: `'Revo Scan'`. |
| `about` | One line for Settings, marked for translation. |
| `knownVersions` | The project versions it has read. Another version is still read where it can be, and marked in the window. A project that gives `lacks` (fields the brand needs and does not find) is said to be one the app does not know yet. |
| `defaultFolder(env, platform)` | Where the program keeps its projects, or `null`. |
| `projectStamp(dir)` | The file in a folder that changes whenever the project is saved, or `null` when the folder is not a project. |
| `readProject(dir)` | The project (`Project` typedef), or `null`. It only reads. Each scan's `file` must come through `inside()`. |
| `markerSize(project)` | The marker stickers' inner diameter in mm, or `null`. |
| `companions(project, scan, purpose)` | Other files that go into the job beside the scan, as `[from, as]`. Revopoint sends its marker list, named after the scan, when the purpose is a clean. |
| `modeWords(capture, t)` | The brand's own name for its mode, or `null`. The core already says "laser lines" or "full-field". |
| `ownWords(capture, t)` | The program's own settings (`capture.own`) as short phrases for the report. |
| `markersOf(project)` *(optional)* | The markers the project's scan saw, `[[x, y, z]]` in mm in the scan's frame. Used to place the pieces of a part scanned in pieces (`capture/pieces.js`). |
| `frameOf(project)` *(optional)* | The marker frame the scan was made on (a global-marker frame), `[[x, y, z]]` in mm, or `null`. |
| `openFrames` *(optional)* | Opens the frames the program saved, for the app's own fusion (`fuse.js`): a scan is then offered "Fuse again at [ ] mm" and "Check its frames" in the window wherever its project gives `framesBytes`, the size of a frames file with frames in it. Each frame's `id` must stay the same from one opening to the next: the check's steps name frames by it. |
| `program` *(optional)* | The maker's program, for "Scan with …" (`program.js`): `{ name, file, registered, folders(env) }`. `name` is as its installer lists it, `file` is its .exe's name, `registered` is a pattern for its name in Windows' list of installed programs, and `folders` gives where it installs by default. The core finds it, starts it on its own, and waits for its next scan. Windows only. |
| `device` *(optional)* | The scanner itself, on its cable: `{ open({ running, log }) }`, which returns a link `{ state(), at(time), stop() }` (the `Device` and `DeviceLink` typedefs). `running()` says whether the maker's program is open, so the link can stay quiet while it is. `state()` gives `{ connected, temperature, chip, at, calibrated, calibratedOn }` (°C, or `null` when not known), and `at(time)` gives the temperature reading nearest a scan's time. The bridge opens the link when the add-on is switched on and stops it when it is switched off. It shows the temperature under "Scan with …" (`device` in the brand's status), and keeps it with each scan taken (`temperature` in the record). |
| `camera` *(optional)* | The scanner's camera, read live as the maker's program left it, with nothing sent (the `Camera` typedef, `capture/live.js`): `{ USB: { vid, pid, iface }, MODES, headOf(head, mode), buttonPresses(), likelyMode(newest) }`. Each of `MODES` is a way the scanner can be left: `{ name, format, size: [w, h], preview: { at, size, step }, periodMs }`, the picture type that reads it, the part of a frame the preview shows (from byte `at`, 8 bits a pixel, every `step`-th pixel), and the usual time between frames. `headOf` reads a frame's first 32 bytes as `{ clock, lines, button }`; `buttonPresses()` follows the frames and names each button pressed; `likelyMode` gives the mode to open from the newest project. The window then offers "Live view" under "Scan with …": the picture, frames a second and frames missed, the kinds of line lit, the buttons, and "Record 3 s". |

Revopoint's `device` (`brands/revopoint/device.js`) runs a small helper,
`s2c-revopoint`, because Node cannot open a Windows HID path. The helper's
source is in `native/revopoint-hid/`, and `node scripts/build-revopoint-hid.mjs`
builds it into `native/revopoint-hid/build/`. It uses MSVC on Windows and cc
on Linux, where it reads hidraw. The installers carry it in
`resources/revopoint-hid/`. The build scripts and the installers workflow
build it first, and `desktop/build/after-pack.cjs` refuses an installer
without it, or with one older than its source. The server looks for it in
`S2C_REVOPOINT_HELPER`, then in the app's resources, then in that build
folder. If it is missing, the add-on works as before with no temperature,
and the log says so once.

A brand's `camera` is read by the camera reader, `s2c-camera`, apart from
both helpers above. Its source is `native/camera-reader/s2c-camera.cpp`
(Media Foundation on Windows, V4L2 on Linux), and
`node scripts/build-camera-reader.mjs` builds it into
`native/camera-reader/build/`. The installers carry it in
`resources/camera-reader/`, and `after-pack.cjs` refuses one without it.
The server looks for it in `S2C_CAMERA_READER`, then in the app's
resources, then in that build folder. It needs no NVIDIA card, so the live
view runs on every computer that scans. Its pictures never come into the
service whole: only each frame's first bytes, a small preview five times a
second, and recordings it writes straight to disk. A stream not looked at
for 10 s is stopped, so the laser is not left on for nobody, and it is
refused while the maker's program is open, since that program holds the
camera.

Fusion's binning runs on an NVIDIA card through the graphics card helper,
`s2c-capture`, the third program of the add-ons (`compute.js`). It is an
ordinary C++ program (`native/capture-helper/s2c-capture.cpp`) that carries
its kernels compiled to PTX (`s2c-capture.ptx`, kept in the repository beside
its source `s2c-capture.cu`). The card's own driver turns the PTX into the
card's code. `node scripts/build-capture-helper.mjs` builds it with MSVC or
c++ and no CUDA toolkit. After a change to `s2c-capture.cu` or
`s2c-capture.h`, add `--kernels`, which needs the toolkit's `nvcc`; the
build and `server/test/capturehelper.test.js` refuse a PTX older than its
source. The installers carry it in `resources/capture-helper/` (about 0.2 MB),
and `after-pack.cjs` refuses a build without it, or with one that has NVIDIA's
CUDA run-time linked in, whose licence does not fit the AGPL (`NOTICE.md`).
The server looks for it in `S2C_CAPTURE_HELPER`, then in the app's resources,
then in `native/capture-helper/build/`. Settings › Add-ons › "Fuse scans again
on" (`capture.compute`) chooses Auto, the graphics card or the processor. On
Auto a computer with no NVIDIA card, a driver or card too old, or a card that
fails on the way uses the processor, which gives the same scan. It takes the
GTX 16 and RTX 20 series and newer.

On Linux, `/dev/hidraw*` is open to root only unless a udev rule gives the
scanner to the person at the computer. The rule is
`desktop/build/linux/70-scan2cad-revopoint.rules`: the scanner's HID node
(USB `2207:110C`) tagged `uaccess`, read before `73-seat-late.rules`, which
applies the tag. The .deb installs it in `/usr/lib/udev/rules.d/` (fpm, by
`deb.fpm` in `electron-builder.yml`; the package owns it, so it goes when
the app is removed). udev reads a new rule by itself, so the scanner only
needs unplugging and plugging in again. An AppImage cannot install it, so
the rule also sits beside the helper in `resources/revopoint-hid/`. When the
helper finds the scanner but may not open it, it says `denied <node>`. The
window then says so under the add-on and shows the one command that copies
the rule into `/etc/udev/rules.d/` and tells udev, which the log gives too.
While it waits, the scanner is looked for once a minute, not every 15 s. On
a Steam Deck the `sudo` in that command needs a password set first
(`passwd` in Desktop mode), and `/etc` keeps the rule through SteamOS
updates. `after-pack.cjs` refuses a Linux build without the rule beside
the helper, or one not run from `desktop/`, where fpm looks for it. The
file is kept with LF line ends (`.gitattributes`): a CR would end up
inside the rule's last value. The helper passes the server only what it is
there for: the temperature answers and the calibration temperature. It
drops everything else the scanner sends.

`readProject` gives `settings: { mode, modeCode, halfDepth, own, globalMarkers }`:

- `mode` is one of the core's `MODES` (`'laser'`, `'full-field'`) or `null`.
- `modeCode` is the program's own number for its mode.
- `own` holds up to 8 small numbers or short words.

The core adds `from`, `software`, `version`, `kind`, `spacing`/`edge`, `markers`, `markerMm`, `calibration` and, from a `device`, `temperature`. `keptCapture` keeps nothing else.

## Steps

1. Make `server/src/capture/brands/<id>/` with its reader(s) and an `index.js` as above.
2. Add it to `BRANDS` in `addons.js`. Settings and the window pick it up from there.
3. Run `node scripts/i18n-extract.mjs` (it reads all of `src/capture`), turn `public/locales/en.json` back to CRLF, and translate the new texts into every language.
4. Test it the way `server/test/revo.test.js` tests the made-up "Acme" brand. Use made-up projects, never a person's own.
5. Try it in the window on a copy of real projects: the add-on off at first, then on, then a scan taken, with the program's projects unchanged after.

## Rules every brand keeps

- **Off by default.** Nothing of a brand is watched, listed or served until its add-on is switched on. Anything new it brings to the window goes behind the same switch.
- **Read-only.** A maker's projects folder is never written to, moved or locked. The take copies files into the job.
- **The serial is a key only.** A scanner's serial goes through `scannerKey(id, serial)` and nowhere else. It is never kept, logged, shown or sent to the window.
- **Paths stay inside.** Any file a project names comes through `inside()`.
- **The maker's own program is left alone.** Read only what it writes to disk. Never load, ship or take apart its files. It may be started, as a person would start it, but never sent a key or driven.
- **The scanner is sent only what its maker's program was seen sending,** with the same values and no more often. A device link sends nothing while that program is open. It never writes to the scanner, and it never reads its activation file or serial.
- **Texts marked.** Anything shown in the window or a report is marked for translation, except the program's own name.
- **Moves with the computer, not the settings file.** `addons` and `scanners` stay on the computer they were set on (`settingsio.js`).
