@echo off
rem SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
rem scan2cad-mcp: Scan2CAD Local as an MCP server, for your own AI agent (Claude Code, Claude Desktop, Codex).
rem The app's own executable runs it as Node, as it does the scan2cad command.
setlocal
set ELECTRON_RUN_AS_NODE=1
"%~dp0Scan2CAD Local.exe" "%~dp0resources\server\bin\scan2cad-mcp.mjs" %*
exit /b %ERRORLEVEL%
