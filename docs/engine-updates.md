<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Engine updates

The Banana Scan engine can be updated without a new installer. An engine
update is one file, `Banana-Scan-<commit>.s2c-engine`. You make it from the
engine `engine.json` pins and give it to clients however you like: email, a
download link, a USB stick. Nothing is checked or fetched on its own. There
is no feed for engine updates; the app's own come from the GitHub releases
([updates.md](updates.md)).

In the app: **Settings → Updates → Banana Scan engine → Install an engine
update…**, then pick the file.

## Making one

Move the pin and test as for an installer (`engine.json`,
`scripts/setup.ps1`, the fridge bracket). Then:

```
node scripts/engine-package.mjs build --key <path to scan2cad-update-current.pem>
```

The file lands in `dist-desktop/`. The script refuses what the installer
build refuses: an `engine/` with uncommitted changes, or one that is not at
the pinned commit. It asks for the key's passphrase, or reads
`UPDATE_KEY_PASSPHRASE`. It also refuses a key that is not in
`desktop/update-keys.json`.

- `--min-app 0.12.0` sets the oldest app the engine runs with. The default
  is the app version in `desktop/package.json`.
- `verify --in <file>` checks a package as the app does.

The package holds the engine's built page (`dist/`), its agent server
(`mcp/`, with the packages it runs with, filtered as the installer filters
them), its licence, and its **complete source for that commit**
(`engine-source.zip`, `ENGINE-SOURCE.txt`). A package without the source is
refused.

## How the app checks it

The package has a signed index. The index lists every file with its size
and SHA-512, the commit and its date, and the oldest app it runs with. It is
signed with Ed25519 using the **update keys** (`desktop/update-keys.json`),
under a context of its own. So a signature made for an app update is never
valid for an engine package, and the other way round. No paid
code-signing certificate is involved.

- **Signed with a key of the app:** installed at once.
- **No signature, or signed by a key the app does not have:** the app warns
  that it is not from the maker and installs it only if the person says
  yes. Banana Scan is AGPL, so whoever has the app may run an engine they
  built.
- **A signature that names a key of the app but does not match:** refused.
  The index was changed after signing.
- **A file whose size or SHA-512 differs from the index, a path outside the
  engine folder, a cut-short file, a package for a newer app, or one not
  newer than the engine the installer bundled:** refused, and nothing is
  written.

## Where it is kept

Installed engines are kept outside the install folder, which an app update
replaces:
- Windows: `%LOCALAPPDATA%\Scan2CAD Local\engines\<commit>\`
- Linux: `~/.local/share/Scan2CAD Local/engines/<commit>/`

The package is unpacked into `<commit>.part`, checked file by file, and then
renamed. `engines/active.json` names:
- the engine in use;
- the one before it;
- whether the one in use has started yet;
- any engine that failed.

Only the active and the previous engines are kept.

The installer writes `resources/engine/ENGINE.json` (the bundled engine's
commit and date). An installed engine is used only while it is **newer** than
the bundled one. So an app update that bundles a newer engine runs its own,
and the older download is passed over.

## Switching and falling back

The app switches engines without restarting. It switches once no part is
being built, no scan waits in the queue, and no part is open live or in
Banana Scan's own window. Until then Settings says what it is waiting for.
The switch:
1. stops the engine's server;
2. empties the engine window, without closing it (closing the app's last
   window would quit the app);
3. clears the page cache;
4. starts the server from the new folder and pairs the page again.

If a new engine does not start or pair the first time, it is marked failed.
The app goes back to the engine before it (else the bundled one), and
Settings says so. Once an engine has paired, it is kept. **Use the built-in
engine** sets an installed engine aside.

## The source (AGPL)

Each installed engine keeps its own `engine-source.zip` and
`ENGINE-SOURCE.txt`. The following name the engine actually running and
point to its source:
- Settings → Updates ("Its source code");
- Help → About;
- the diagnostics bundle (`engine.inUse`).

The bundled engine's source stays in `resources/` as before.

## Code

| What | Where |
|---|---|
| Package format, checks, folders, choice at start | `server/src/enginepack.js` |
| Install, switch and fallback in the service | `server/src/engineupdate.js` |
| The fallback when pairing | `pairOrFallBack` in `server/src/engine.js` |
| Making a package | `scripts/engine-package.mjs` |
| Settings section | `server/public/app/updates.js` |
| Desktop (file picker, source, About) | `desktop/main.cjs`, `desktop/engine-window.cjs` |
| Tests | `server/test/enginepack.test.js` |
