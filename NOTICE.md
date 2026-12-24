<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Third-party components

Scan2CAD Local is free software under the GNU AGPL-3.0-only, © 2026 Uname-a
(see LICENSE); commercial licences are available for those the AGPL does not
suit (see COMMERCIAL.md). Its own source comes with it, as
`resources/app-source.zip`; `resources/APP-SOURCE.txt` names the exact commit.

It includes the components below, each under its own licence, whichever of
the two the app itself is under.

## Banana Scan — GNU AGPL-3.0

Scan2CAD Local runs Banana Scan as a separate program: its built app and its
agent server, in `resources/engine` of the installed app, started as their own
process and reached through the agent server's public protocol (MCP) and the
page's WebSocket. The one other thing the app does in Banana Scan's page is
click its "allow agent data" button for you, once you have agreed to the same
in the app's own setup. Banana Scan is a fork of ScanRuler by Stefan Hermann
(CNC Kitchen), under the GNU Affero General Public License v3; its licence is
in `resources/engine/LICENSE`, and at https://www.gnu.org/licenses/agpl-3.0.html.

**Source code.** The complete corresponding source of the Banana Scan version
in this app comes with it, as `resources/engine-source.zip`, and is published
at https://github.com/Uname-a/banana-scan — the exact commit is named in
`resources/ENGINE-SOURCE.txt`. You may use, study, change and share Banana Scan
under its licence.

## llama.cpp — MIT

The built-in model runner is llama.cpp's `llama-server` (the Vulkan build on
Windows and Linux), by the ggml authors, under the MIT licence. It is in
`resources/llama` with its licence (`LICENSE-llama.cpp`); `BUILD.json` beside
it names the exact release. Models you download (Qwen, gpt-oss, Gemma,
Mistral) come from Hugging Face under their own licences, shown on each
model's page.

## three.js — MIT

The results page's 3D view uses three.js 0.180.0 (its build, OrbitControls and
STLLoader, unchanged), in `resources/server/public/vendor/three` with its
licence.

## OpenCascade (occt-wasm) — LGPL-2.1 with the OCCT exception

The faces of a part's STEP file are read, for the 3D view, by occt-wasm 5.28.0
(MIT or Apache-2.0), unchanged, which contains OpenCascade Technology under the
LGPL-2.1 with the Open CASCADE exception. It is in
`resources/server/node_modules/occt-wasm` with its licences; `SOURCE.txt`
there says where its source is. It is a separate file, loaded as it is, and can
be replaced by another build of the same version.

## NVIDIA graphics cards

Nothing of NVIDIA's is in this app. The scanner add-ons' graphics card helper
(`resources/capture-helper`) is this app's own program. It uses the driver
library that is installed with an NVIDIA card, where there is one, and its own
kernels, compiled with NVIDIA's compiler and turned into the card's code by
that driver. NVIDIA's CUDA run-time is not linked in or sent along: its licence
does not let it be put under an open-source licence, which the helper is under.
Without an NVIDIA card or its driver, the app does the same work on the
processor. NVIDIA and CUDA are trademarks of NVIDIA Corporation, which has no
part in this app.

## Electron and Chromium

The app is built on Electron (MIT), which includes Chromium and its
components; their licences are in `LICENSE.electron.txt` and
`LICENSES.chromium.html` beside the app's executable.

## npm packages

The service and Banana Scan's agent server include npm packages under MIT,
ISC, Apache-2.0, BSD-2-Clause, BSD-3-Clause and Unlicense licences. Each keeps
its licence file in its folder under `node_modules/`; the list with names,
versions and licences is `resources/THIRD-PARTY-NOTICES.txt`.
