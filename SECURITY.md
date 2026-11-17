<!-- SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary -->
# Security

Scan2CAD Local runs on your computer: a service on 127.0.0.1, the Banana Scan
engine beside it, and an AI model you choose (on this computer, or a provider's
over HTTPS with your key). If you find a way to break any of that — reach the
service or the engine from another machine or another page, read or write files
the app shouldn't, get a key out of the app, or steer the AI model into doing
any of these — please tell us privately first.

## Reporting a problem

- **Where:** `SECURITY-CONTACT-TO-BE-FILLED-IN` (an address the team reads).
  <!-- Replace the placeholder above with the security contact before the next release. -->
- **Not** in a public issue, a forum or a pull request while it is unfixed.
- **What helps:** the app's version (Help → About), Windows or Linux, what you
  did, what happened, and what you expected. A scan or project file that shows
  it, if it is yours to share, and the app's log (`scan2cad.log` in its
  settings folder) — look it over first.

We will tell you we have it, what we will do, and when the fix ships, and
credit you in the changelog unless you'd rather not.

## What this covers

- The app as installed: the service (`server/`), the desktop shell
  (`desktop/`) and the installers.
- The build and release workflows (`.github/`).

Banana Scan, the engine, is a separate open-source project
([Uname-a/banana-scan](https://github.com/Uname-a/banana-scan), AGPL-3.0). A
problem in it alone goes to that project; tell us too, so we can move the
engine to a fixed commit (`engine.json`).

## Supported versions

Only the latest release gets fixes.

## What we watch

- `npm audit` every week on the service's, the shell's and the engine's agent
  server's dependencies (`.github/workflows/audit.yml`); a high or critical
  issue in what ships fails the run.
- Dependabot proposes dependency and GitHub Actions updates
  (`.github/dependabot.yml`).
- The tests run on every push, on Windows and Linux, and once more with the
  engine built (`.github/workflows/tests.yml`).
