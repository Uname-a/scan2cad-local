<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Updates in the app (AUDIT F1, L8)

The engine is updated apart from the app, from a file: see
[engine-updates.md](engine-updates.md).

The desktop app checks this repository's latest GitHub release when it
starts and once a day after that. Settings → Updates shows what it found, and has the switch that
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

**An old list served again** holds copies off a fix by saying nothing is new.
So a list says when it was signed and until when it holds, 90 days unless the
signing says otherwise. Past that day a copy that finds nothing newer in it no
longer says "Up to date", but that a newer version may be out which the
address does not show. A newer version in it is still taken: it is signed. A
list without the date reads as before, and copies from 0.6.0 to 0.12.0, which
do not know the date, read a list that has one.

A stranger who controls the server, the network or the address can stop
updates from arriving. They cannot make the app install anything you did not
sign.

**Code signing of the installers (AUDIT L1) is on hold.** The update does not
depend on it. Once the installers are signed, `verifyInstaller` in
`desktop/updates.cjs` is where the publisher check goes, as a second check
before the installer runs.

**What a check sends:** one request to GitHub for `latest.json`. GitHub sees
the computer's internet address, as with any web page, and nothing else: no
licence, id or version is sent. The update address is shown in Settings,
and clients can change it or turn the check off.

## Where it comes from

The feed is the `latest.json` on the latest release of this repository:

```
https://github.com/Uname-a/scan2cad-local/releases/latest/download/latest.json
```

- The address is built into the app (`"feed"` in `desktop/update-keys.json`).
  GitHub always points it at the release marked **Latest**. Drafts and
  pre-releases are never that.
- `latest.json` names each installer at its own release's address
  (`releases/download/vX.Y.Z/`), so a download under way goes on when a newer
  release comes out.
- **A release published without `latest.json` stops updates** for every copy
  until it is added: the check then says that it could not reach the address.
- To move to another host, change `"feed"`, and set the repository variables
  `UPDATE_BASE_URL` and `UPDATE_LINK` (`{version}` is filled in). Copies
  already out go on asking the old address, so keep `latest.json` there too.

**Copies without the address built in:** 0.6.0 to 0.12.0 carry the keys but no
address. They update too, once the address above is put in Settings → Updates
→ Update address. 0.5.0 and older have no updater: send those the installer by
hand.

## The keys

Both key pairs were made on 17 November 2026 with
`node scripts/make-update-key.mjs`: `current`, which signs, and `spare`
(licensing plan, decision 11). The public halves are in
`desktop/update-keys.json`. The private halves are encrypted with your
passphrase, in `~/Scan2CAD-update-keys/`, never in the repository.

**Keep the private keys safe (L11).**
- Put both files and the passphrase in your password manager, plus one
  offline backup (a USB stick in a drawer).
- Delete `scan2cad-update-spare.pem` from the computer. It is needed only if
  the current key leaks.
- Use one key for updates and another for licences (L2), so a leak of one
  does not touch the other.

## Each release

1. **Build.** Bump the version in `desktop/package.json` and
   `server/package.json`, and write its `## X.Y.Z — date` section in
   `CHANGELOG.md`. Merge to `main` and run the installers workflow by
   hand, on `main` or the version's tag (it refuses any other ref).
   Besides the installers, it uploads an **`update-manifest`**
   artifact with `latest.unsigned.json`: each installer's size and SHA-512,
   and the notes. It also makes a draft release of the version holding all
   of it, with `SHA256SUMS.txt` and the SBOMs.

2. **Sign** on your own computer, where the key is. Read the draft first,
   then (0.13.0 stands for the version; `dist-desktop/` is not in git):

   ```bash
   gh release download v0.13.0 --dir dist-desktop/v0.13.0
   node scripts/update-manifest.mjs sign --in dist-desktop/v0.13.0/latest.unsigned.json --key ~/Scan2CAD-update-keys/scan2cad-update-current.pem --out dist-desktop/v0.13.0/latest.json --dir dist-desktop/v0.13.0
   ```

   It asks for the passphrase. It refuses any key that is not in
   `desktop/update-keys.json`, because the app would refuse what it signs. It
   then checks the result as the app will, including each installer's hash.

   To sign in CI instead, set the repository secrets
   `UPDATE_SIGNING_KEY` (the PEM file's text) and `UPDATE_KEY_PASSPHRASE`.
   The draft then has `latest.json` on it already. That puts the key on
   GitHub, so signing locally is the safer default.

3. **Publish**, with `latest.json` on the draft first:

   ```bash
   gh release upload v0.13.0 dist-desktop/v0.13.0/latest.json
   gh release edit v0.13.0 --draft=false --latest
   ```

   Copies of the app find it at their next start, or within a day.
   Running the workflow again for a draft replaces its installers and takes
   off a `latest.json` signed for the ones before: sign again.

4. **Renew** the list when no release comes out within its 90 days, or every
   copy starts saying that its list is out of date. The same key, nothing
   built (`--days 180` for longer):

   ```bash
   gh release download v0.13.0 --pattern latest.json --dir dist-desktop --clobber
   node scripts/update-manifest.mjs renew --in dist-desktop/latest.json --key ~/Scan2CAD-update-keys/scan2cad-update-current.pem --out dist-desktop/latest.json
   gh release upload v0.13.0 dist-desktop/latest.json --clobber
   ```

5. **Check** a published feed at any time (it says until when the list holds):

   ```bash
   curl -L -o latest.json https://github.com/Uname-a/scan2cad-local/releases/latest/download/latest.json
   node scripts/update-manifest.mjs verify --in latest.json
   ```

**Where an installer came from** can be checked by anyone, apart from the
update key: the workflow has GitHub sign a statement that the files were built
by it, at that commit (a build attestation).

```bash
gh attestation verify Scan2CAD-Local-Setup-0.13.0.exe --repo Uname-a/scan2cad-local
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

3. **Publish** the beta's release, then put this `latest.json` over the one
   on the latest **stable** release, where the app looks:

   ```bash
   gh release edit v0.14.0-beta.1 --draft=false
   gh release upload v0.13.0 latest.json --clobber
   ```

   The workflow marks a beta's draft as a pre-release. Keep it so: as the
   latest release it would hide the stable one's `latest.json`.

While the beta is still the newer one, sign the next stable release with
`--with` too, or the beta drops out of the manifest.

## What a public feed means

The repository is public since 23 December 2026, so its releases are the
feed, with no server or second repository to keep. **Anyone can download the
installers**, which the AGPL allows them anyway. The signature, not the
host, is what makes an update trusted: someone who got into the GitHub
account could take updates away, but could not have the app install anything
you did not sign.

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
