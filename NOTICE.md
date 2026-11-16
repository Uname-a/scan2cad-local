<!-- SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary -->
# Third-party components

Scan2CAD Local is proprietary (see LICENSE). It includes the components below,
each under its own licence.

## Banana Scan — GNU AGPL-3.0

Scan2CAD Local runs Banana Scan as a separate program: its built app and its
agent server, in `resources/engine` of the installed app, started as their own
process and reached only through the agent server's public protocol (MCP) and
the page's WebSocket. Banana Scan is a fork of ScanRuler by Stefan Hermann
(CNC Kitchen), under the GNU Affero General Public License v3; its licence is
in `resources/engine/LICENSE`.

**Source code.** The complete corresponding source of the Banana Scan version
in this app comes with it, as `resources/engine-source.zip`, and is published
at https://github.com/Uname-a/banana-scan — the exact commit is named in
`resources/ENGINE-SOURCE.txt`. You may use, study, change and share Banana Scan
under its licence.

## Electron and Chromium

The app is built on Electron (MIT), which includes Chromium and its
components; their licences are in `LICENSE.electron.txt` and
`LICENSES.chromium.html` beside the app's executable.

## npm packages

The service and Banana Scan's agent server include npm packages under MIT,
ISC, Apache-2.0, BSD-2-Clause, BSD-3-Clause and Unlicense licences. Each keeps
its licence file in its folder under `node_modules/`; the list with names,
versions and licences is `resources/THIRD-PARTY-NOTICES.txt`.
