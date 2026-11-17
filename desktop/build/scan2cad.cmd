@echo off
rem SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
rem scan2cad: scans to CAD from the command line, through Scan2CAD Local.
rem The app's own executable runs the command as Node (as VS Code's "code" does).
setlocal
set ELECTRON_RUN_AS_NODE=1
"%~dp0Scan2CAD Local.exe" "%~dp0resources\server\bin\scan2cad.mjs" %*
exit /b %ERRORLEVEL%
