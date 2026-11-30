<!-- SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary -->
# Updates in the app (AUDIT F1, L8)

The engine is updated apart from the app, from a file: see
[engine-updates.md](engine-updates.md).

The desktop app checks a release feed when it starts and once a day after
that. Settings → Updates shows what it found, and has the switch that
turns the check off. When a newer version is out:

1. The app downloads it in the background and checks it.
2. It says **"Version X is ready"** in the header and in Settings, with
   that version's changelog section.
3. It installs the update when the app is restarted or quits, and only
   when no scan is running or waiting in the queue. "Restart now" asked
   while scans run waits until the queue is done.

What each kind of install does:
- **Windows (NSIS)** runs the new installer silently over the old one.
- **The Linux AppImage** swaps in the new AppImage.
- **The .deb** only says that a new version is out, with a link. Its files
  belong to the system's package manager.

**Help → Check for updates…** makes the same check at once. It says that
this is the latest version, that version X is ready (with its changelog
section, and "Restart now and update"), or what went wrong.

The code is in `desktop/updates.cjs`, with its tests in
`server/test/updates.test.js`. It is wired into the app in
`desktop/main.cjs` ("Updates in the app"). There is no dependency: it uses
`node:crypto` and Electron's `net`.

## Why it can be trusted

The feed is one file, `latest.json`, the **signed manifest**. It names:
- the version;
- its notes, taken from that version's section of `CHANGELOG.md`;
- for each installer, its file name, size and **SHA-512**.

The signature is **Ed25519**, made with a private key that only you hold.
The app carries the **public keys**, in `desktop/update-keys.json`.

**Refused, and said so in plain words in Settings → Updates (each refusal is
also in the app's log):**
- **A manifest no built-in key signed.** This covers one changed by a
  single byte, one signed by someone else, and one signed for anything
  other than an update manifest. Nothing is downloaded.
- **A manifest for another app, or with fields that are wrong.** This
  includes a file name with a folder in it, or the wrong kind of file.
- **A download whose size or SHA-512 differs from the signed one.** It is
  deleted, never run. It is stopped as soon as it grows past the signed
  size.
- **An installer that changed on disk after it was checked.** It is
  checked once more right before it runs.
- **An older version offered again (a rollback).** It is not refused, but
  nothing is offered: only a newer version is.

A stranger who controls the server, the network or the address can stop
updates from arriving. They cannot make the app install anything you did not
sign.

**Code signing of the installers (AUDIT L1) is on hold.** The update does not
depend on it. Once the installers are signed, `verifyInstaller` in
`desktop/updates.cjs` is where the publisher check goes, as a second check
before the installer runs.

**What a check sends:** one request for `latest.json`. The server sees the
computer's internet address, as with any web page, and nothing else: no
licence, id or version is sent. The update address is shown in Settings,
and clients can change it or turn the check off.

## Turning it on: what you do once

1. **Make the keys:**

   ```bash
   node scripts/make-update-key.mjs
   ```

   It asks for a passphrase twice, and does not show it. Then:
   - it makes **two** key pairs, `current` and `spare` (licensing plan,
     decision 11);
   - it writes each private key, encrypted with the passphrase, to
     `~/Scan2CAD-update-keys/` (`--out` for elsewhere; never inside the
     repository);
   - it fills both public keys into `desktop/update-keys.json`.

   It never prints a private key.

2. **Keep the private keys safe (L11).**
   - Put both files and the passphrase in your password manager, plus one
     offline backup (a USB stick in a drawer).
   - Delete `scan2cad-update-spare.pem` from the computer. It is needed only
     if the current key leaks.
   - Use one key for updates and another for licences (L2), so a leak of
     one does not touch the other.

3. **Choose where the feed lives** (see "Where to host it", below). Then put
   the manifest's address in `"feed"` in `desktop/update-keys.json`, for
   example `https://github.com/<owner>/scan2cad-local-releases/releases/latest/download/latest.json`.

4. **Commit `desktop/update-keys.json`** (public keys only) and build a
   release.
   - A copy built before this step says "Updates are not set up" and checks
     nothing.
   - Copies already with clients (0.5.0 and older) have no updater. Send
     them the first version that has one by hand.

## Each release

1. **Build.** Bump the version in `desktop/package.json` and
   `server/package.json`, and write its `## X.Y.Z — date` section in
   `CHANGELOG.md`. Merge to `main` and run the installers workflow by
   hand, on `main` or the version's tag (it refuses any other ref).
   Besides the installers, it uploads an **`update-manifest`**
   artifact with `latest.unsigned.json`: each installer's size and SHA-512,
   and the notes. It also makes a draft release of the version holding all
   of it, with `SHA256SUMS.txt` and the SBOMs.

2. **Sign** on your own computer, where the key is:

   ```bash
   node scripts/update-manifest.mjs sign --in latest.unsigned.json --key ~/Scan2CAD-update-keys/scan2cad-update-current.pem --out latest.json --dir <the installers>
   ```

   It refuses any key that is not in `desktop/update-keys.json`, because
   the app would refuse what it signs. It then checks the result as the app
   will, including each installer's hash.

   To sign in CI instead, set the repository secrets
   `UPDATE_SIGNING_KEY` (the PEM file's text) and `UPDATE_KEY_PASSPHRASE`.
   The workflow then uploads `latest.json` ready to publish. That puts the
   key on GitHub, so signing locally is the safer default.

3. **Publish.** Upload the installers and `latest.json` to the host.
   - If the installers are downloaded from somewhere other than beside
     `latest.json` (a GitHub release's own folder, say), build with
     `--base-url`. In the workflow, that is the variable `UPDATE_BASE_URL`,
     for example `https://github.com/<owner>/scan2cad-local-releases/releases/download/v{version}/`.
   - `UPDATE_LINK` (`--link`) is the page a .deb install is sent to.
   - Publish the installers before `latest.json`, so no app is told about a
     file it cannot download yet.

4. **Check** a published feed at any time:

   ```bash
   node scripts/update-manifest.mjs verify --in latest.json --dir <the installers>
   ```

## Betas

Settings → Updates → "Versions to take" is **Stable** unless the person
chooses **Beta**. Both read the same `latest.json`:
- The manifest's own fields are the stable release. A **`beta`** section
  beside them, marked `"channel": "beta"`, names a pre-release: its
  version, notes and installers. The one signature covers both.
- Stable takes the stable release alone. A pre-release version is never
  offered to it, marked or not. Copies of 0.10.0 and older do not read the
  `beta` section.
- Beta takes the newer of the two, so a tester moves on to the release once
  it is out.
- Back on Stable, a beta that was downloaded but not installed is deleted.
  One that is installed stays until a newer stable version is out: the app
  never goes back a version.

To publish a beta:
1. **Build** it with a pre-release version, such as `0.11.0-beta.1`, in both
   `package.json` files, with its own `## 0.11.0-beta.1` section in
   `CHANGELOG.md`. The manifest is built marked `"channel": "beta"`.
2. **Sign** it on your own computer beside the manifest published now. CI
   does not sign betas, as it does not have that manifest:

   ```bash
   node scripts/update-manifest.mjs sign --in latest.unsigned.json --with <the published latest.json> --key ~/Scan2CAD-update-keys/scan2cad-update-current.pem --out latest.json --dir <the beta's installers>
   ```

3. **Publish** the beta's installers, then this `latest.json` over the old
   one, at the same address. On GitHub, mark the beta's release as a
   pre-release and put `latest.json` on the latest stable release, where
   `releases/latest/download/` looks. Build with `--base-url`, as each
   release's installers have their own address.

While the beta is still the newer one, sign the next stable release with
`--with` too, or the beta drops out of the manifest.

## Where to host it

The repository is private, so clients cannot download from its releases.
The options:

| | Cost | Work per release | Notes |
|---|---|---|---|
| **A public, releases-only GitHub repository** (`scan2cad-local-releases`: no code, only releases) | Free | `gh release create vX.Y.Z <installers> latest.json -R <owner>/scan2cad-local-releases` | HTTPS and a CDN. `releases/latest/download/latest.json` always points to the newest release. Each release's files stay at their own address. Assets can be up to 2 GB each. |
| A static host (Cloudflare R2 or Pages, S3, Netlify) | Free to a few dollars a month at this size | Upload with its tool | Your own domain. An address nobody lists is not a secret, though. |
| Your own server | Yours | Copy the files | Only worth it if you later want downloads to need a licence (L4). |

**Recommendation: a public, releases-only GitHub repository.** It costs
nothing, needs no new account, works through the `gh` you already use, and
the address is stable.

The trade-off is that **the installers can be downloaded by anyone**. That
is fine once the licence file (L2) is in, because a copy without a licence
does not run. Before then, a client could pass the address on. If that
matters before L2, use a static host whose address you give only to
clients. The app works the same either way, because the signature, not the
host, is what makes an update trusted.

Creating that repository, or any account, is your decision. Nothing here
creates either.

## Replacing a leaked key

If the current private key leaks:

1. **Sign with the spare from now on.** Every app already with clients
   accepts it, so the next update, signed by the spare, reaches them all.
2. **In that release**, empty the `"current"` slot in
   `desktop/update-keys.json`, then make a new spare:
   `node scripts/make-update-key.mjs --slot spare`. If you prefer, move the
   spare into `"current"` and make a new spare.
3. **Once clients have that release**, what the leaked key signs is refused.
   Until then a thief could sign an update for the copies that still carry
   the old key. That is the reason to get the release out fast, and to tell
   clients.

A lost key (not leaked) works the same way, without the urgency.

## Trying it locally

From the sources (a scratch profile; never the installed app):

```bash
SCANLOCAL_UPDATE_KEYS_FILE=<a test update-keys.json> SCANLOCAL_UPDATE_KIND=win-nsis npm --prefix desktop start
```

The app then:
- takes the test keys;
- downloads as if it were installed, but never runs an installer;
- with the feed set in Settings → Updates to `http://127.0.0.1:<port>/latest.json`,
  offers a version newer than its own and refuses a tampered manifest or
  file.

Plain `http` is accepted only on this computer: a feed elsewhere must be
`https`.
