<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Commercial licensing

Scan2CAD Local is open source under the **GNU AGPL-3.0-only** (see
[LICENSE](LICENSE)), © 2026 Uname-a. You may use it, change it, run it for
others and pass it on, free of charge. The condition is the AGPL's: if you
give the app to anyone, or let people use your version of it over a network,
you must give them the complete source of that version under the same
licence.

If that does not suit what you are building, a **commercial licence** is
available in place of the AGPL. The usual reasons:

- you want to build the app's scan-to-CAD pipeline, its scan cleanup or its
  checks into **closed-source software** (scanner software, a CAD add-in, an
  inspection or quoting service), or
- you want to run a changed version for your customers **without publishing
  your changes**, or
- you ship it inside a product whose terms the AGPL does not fit.

All of the app's own code has one copyright holder, so such a licence can be
granted directly.

Contact: **Uname-a**, through <https://github.com/Uname-a>.

## What a commercial licence covers, and what it cannot

It covers Scan2CAD Local's own code: `server/`, `desktop/`, `scripts/` and
`native/` in this repository.

It does not change the licence of anything in the app that is someone
else's. [NOTICE.md](NOTICE.md) lists all of it; the parts that matter most:

- **Banana Scan, the engine**, is a fork of ScanRuler by Stefan Hermann (CNC
  Kitchen) and stays under the GNU AGPL-3.0-only in every copy of the app,
  whatever licence the app itself is under. The app runs it as a separate
  program and talks to it only through its public protocols, and its complete
  source goes with every installer. Its code can be had on other terms only
  from its own copyright holder: CNC Kitchen sells commercial licences for
  ScanRuler (see `COMMERCIAL.md` in
  <https://github.com/CNCKitchen/ScanRuler>).
- **Open CASCADE Technology**, which reads a part's STEP faces (inside
  occt-wasm), stays under the LGPL-2.1 with the Open CASCADE exception. It is
  a separate file, loaded as it is and replaceable; its notice, the pointer to
  its source and the right to replace it go with any product that ships it.
- **llama.cpp, three.js, Electron, Chromium and the npm packages** keep their
  own licences (MIT, ISC, Apache-2.0, BSD and others).
- **AI models** you download keep the licences their makers gave them.
- **Test scans** (`testdata/`) are not in this repository and not part of the
  software.

## Contributions

Both licences can only go on being offered for the whole of the app while one
copyright holder may license all of it. So a contribution is taken only with
an agreement that lets the copyright holder license it under both. Ask before
sending one.
