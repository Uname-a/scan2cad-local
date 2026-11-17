#!/bin/sh
# SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
# scan2cad: scans to CAD from the command line, through Scan2CAD Local.
# The app's own executable runs the command as Node.
here="$(dirname "$(readlink -f "$0")")"
ELECTRON_RUN_AS_NODE=1 exec "$here/scan2cad-local" "$here/resources/server/bin/scan2cad.mjs" "$@"
