#!/bin/sh
# SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
# scan2cad-mcp: Scan2CAD Local as an MCP server, for your own AI agent (Claude Code, Claude Desktop, Codex).
# The app's own executable runs it as Node, as it does the scan2cad command.
here="$(dirname "$(readlink -f "$0")")"
ELECTRON_RUN_AS_NODE=1 exec "$here/scan2cad-local" "$here/resources/server/bin/scan2cad-mcp.mjs" "$@"
