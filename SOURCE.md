<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Source code

Scan2CAD Local is free software under the GNU Affero General Public License v3
(see LICENSE). It is made of:

- **Banana Scan** (`engine/`): a fork of ScanRuler by Stefan Hermann
  (CNC Kitchen), AGPL-3.0. The fork's source is at
  https://github.com/Uname-a/banana-scan, and its upstream at
  https://github.com/CNCKitchen/ScanRuler.
- **The scanlocal service and desktop app** (`server/`, `desktop/`, `tools/`):
  AGPL-3.0, in the same workspace as this file.

The service and desktop app carry their own source. If you received this
program as an installer, you are entitled to the complete corresponding source
of the version you received: ask whoever gave you the installer. The service
and desktop sources are also inside the installed app, under
`resources/server` and `resources/app.asar`.

Third-party packages bundled under `node_modules/` keep their own licenses
(MIT, ISC, Apache-2.0).
