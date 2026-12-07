// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// After electron-builder lays out the app:
// - copy in the service's and the engine's agent-server node_modules
//   (electron-builder leaves node_modules out of extraResources whatever the
//   filter says, and both run from resources/ as plain Node), never dropping a
//   package's licence or notice file;
// - check the Revopoint add-on's helper came (resources/revopoint-hid), with its udev rule on Linux, and the
//   camera reader (resources/camera-reader);
// - list every bundled package with its version and licence
//   (resources/THIRD-PARTY-NOTICES.txt);
// - ship Banana Scan's complete source for the exact commit built
//   (resources/engine-source.zip, resources/ENGINE-SOURCE.txt) and its licence
//   (resources/engine/LICENSE): it is AGPL-3.0, and whoever gets the app gets
//   its source. A build refuses to run from an engine with uncommitted changes,
//   since that source would not match.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const root = path.resolve(__dirname, '..', '..')
const engine = path.join(root, 'engine')
const COPIES = [
  ['server/node_modules', 'server/node_modules'],
  ['engine/mcp/node_modules', 'engine/mcp/node_modules'],
]
const SKIP = /[\\/](test|tests|__tests__|\.github|docs?|examples?)[\\/]|\.(map|md|ts)$/i
const LEGAL = /^(licen[cs]e|notice|copying|authors|patents)([.-].*)?$/i

function keep(p) {
  if (LEGAL.test(path.basename(p))) return true
  if (!SKIP.test(p)) return true
  if (p.endsWith('.js') || p.endsWith('.json')) return true
  return !fs.statSync(p).isFile()
}

function packagesIn(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('.')) continue
    const p = path.join(dir, name)
    if (name.startsWith('@')) {
      packagesIn(p, out)
      continue
    }
    const pj = path.join(p, 'package.json')
    if (fs.existsSync(pj)) {
      try {
        const j = JSON.parse(fs.readFileSync(pj, 'utf8'))
        const lic = typeof j.license === 'string' ? j.license : j.license?.type ?? (Array.isArray(j.licenses) ? j.licenses.map((l) => l.type ?? l).join(' OR ') : 'see package')
        out.push({ name: j.name ?? name, version: j.version ?? '', license: lic })
      } catch {
        /* not a package */
      }
    }
    packagesIn(path.join(p, 'node_modules'), out)
  }
  return out
}

function git(...args) {
  return execFileSync('git', ['-C', engine, ...args], { encoding: 'buffer', maxBuffer: 512 * 1024 * 1024 })
}

// The same filter for an engine package (scripts/engine-package.mjs), so it holds what the installer would.
exports.keep = keep

// The Revopoint add-on's helper (CAPTURE.md Y88), built by scripts/build-revopoint-hid.mjs and copied in by
// electron-builder.yml. Without it the add-on works but reads no temperature, so a build without it, or with one
// older than its source, is refused rather than shipped quietly short.
function checkRevopointHelper(resources, platform) {
  if (platform !== 'win32' && platform !== 'linux') return
  const exe = platform === 'win32' ? 's2c-revopoint.exe' : 's2c-revopoint'
  const shipped = path.join(resources, 'revopoint-hid', exe)
  const built = path.join(root, 'native', 'revopoint-hid', 'build', exe)
  const source = path.join(root, 'native', 'revopoint-hid', 's2c-revopoint.c')
  if (!fs.existsSync(shipped)) throw new Error(`The Revopoint helper is not in the build (${shipped}): run node scripts/build-revopoint-hid.mjs first.`)
  if (fs.existsSync(built) && fs.statSync(built).mtimeMs < fs.statSync(source).mtimeMs) {
    throw new Error('The Revopoint helper is older than its source: run node scripts/build-revopoint-hid.mjs again.')
  }
  if (platform !== 'linux') return
  fs.chmodSync(shipped, 0o755)
  // Its udev rule: beside it for an AppImage, and in the .deb's /usr/lib/udev/rules.d by a path fpm reads from the
  // folder the build runs in (electron-builder.yml deb.fpm), which must therefore be desktop/.
  const rule = '70-scan2cad-revopoint.rules'
  if (!fs.existsSync(path.join(resources, 'revopoint-hid', rule))) throw new Error(`The Revopoint helper's udev rule is not in the build (${rule}).`)
  if (!fs.existsSync(path.resolve('build', 'linux', rule))) {
    throw new Error(`Build the Linux installers from desktop/ (npx electron-builder there): the .deb takes build/linux/${rule} from the folder it is built in, ${process.cwd()}.`)
  }
}
exports.checkRevopointHelper = checkRevopointHelper

/** The camera reader (CAPTURE.md Y108), which reads the scanner's camera live: here, and built from its source as it is. */
function checkCameraReader(resources, platform) {
  if (platform !== 'win32' && platform !== 'linux') return
  const exe = platform === 'win32' ? 's2c-camera.exe' : 's2c-camera'
  const shipped = path.join(resources, 'camera-reader', exe)
  const built = path.join(root, 'native', 'camera-reader', 'build', exe)
  const source = path.join(root, 'native', 'camera-reader', 's2c-camera.cpp')
  if (!fs.existsSync(shipped)) throw new Error(`The camera reader is not in the build (${shipped}): run node scripts/build-camera-reader.mjs first.`)
  if (fs.existsSync(built) && fs.statSync(built).mtimeMs < fs.statSync(source).mtimeMs) {
    throw new Error('The camera reader is older than its source: run node scripts/build-camera-reader.mjs again.')
  }
  if (platform === 'linux') fs.chmodSync(shipped, 0o755)
}
exports.checkCameraReader = checkCameraReader

exports.default = async function afterPack(context) {
  const resources = context.electronPlatformName === 'darwin'
    ? path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
    : path.join(context.appOutDir, 'resources')
  checkRevopointHelper(resources, context.electronPlatformName)
  checkCameraReader(resources, context.electronPlatformName)

  // Banana Scan's source must be the source of what ships.
  const dirty = git('status', '--porcelain', '--untracked-files=no').toString().trim()
  if (dirty) throw new Error(`engine/ has uncommitted changes; commit them first, or the bundled source would not match the build:\n${dirty}`)
  const commit = git('rev-parse', 'HEAD').toString().trim()
  const pinned = JSON.parse(fs.readFileSync(path.join(root, 'engine.json'), 'utf8')).commit
  if (commit !== pinned) {
    throw new Error(`engine/ is at ${commit}, but engine.json pins ${pinned}. Check out the pinned commit (the setup script does), or move the pin on purpose and test.`)
  }

  for (const [from, to] of COPIES) {
    const src = path.join(root, from)
    const dst = path.join(resources, to)
    if (!fs.existsSync(src)) throw new Error(`Missing ${src}: run the setup script first.`)
    fs.rmSync(dst, { recursive: true, force: true })
    fs.cpSync(src, dst, { recursive: true, dereference: true, filter: keep })
  }

  fs.writeFileSync(path.join(resources, 'engine-source.zip'), git('archive', '--format=zip', `--prefix=banana-scan-${commit.slice(0, 7)}/`, 'HEAD'))
  fs.writeFileSync(
    path.join(resources, 'ENGINE-SOURCE.txt'),
    [
      'Banana Scan — the engine this app runs as a separate program — is free software',
      'under the GNU Affero General Public License v3 (engine/LICENSE).',
      '',
      `Version in this app: commit ${commit}`,
      'Complete corresponding source: engine-source.zip, beside this file, and',
      `https://github.com/Uname-a/banana-scan/tree/${commit}`,
      '',
    ].join('\n'),
  )
  fs.copyFileSync(path.join(engine, 'LICENSE'), path.join(resources, 'engine', 'LICENSE'))
  // Which engine this is, for engine updates (server/src/enginepack.js): one installed later is used only while it is newer.
  const date = git('show', '-s', '--format=%cI', 'HEAD').toString().trim()
  const repository = JSON.parse(fs.readFileSync(path.join(root, 'engine.json'), 'utf8')).repository
  fs.writeFileSync(path.join(resources, 'engine', 'ENGINE.json'), `${JSON.stringify({ commit, date, repository, bundled: true }, null, 2)}
`)

  const sections = COPIES.map(([, to]) => {
    const pkgs = packagesIn(path.join(resources, to))
      .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
      .filter((p, i, all) => i === 0 || p.name !== all[i - 1].name || p.version !== all[i - 1].version)
    return [`${to.replace(/\\/g, '/')} (${pkgs.length} packages; each keeps its licence file in its folder)`, ...pkgs.map((p) => `  ${p.name}@${p.version}  ${p.license}`)].join('\n')
  })
  fs.writeFileSync(
    path.join(resources, 'THIRD-PARTY-NOTICES.txt'),
    [
      'Scan2CAD Local — third-party components (see NOTICE.md)',
      '',
      `Banana Scan, commit ${commit}  AGPL-3.0-only  (engine/LICENSE, source in engine-source.zip)`,
      'Electron and Chromium  MIT and others  (LICENSE.electron.txt, LICENSES.chromium.html beside the executable)',
      (() => {
        try {
          const b = JSON.parse(fs.readFileSync(path.join(resources, 'llama', 'BUILD.json'), 'utf8'))
          return `llama.cpp ${b.build} (${b.backend})  MIT  (llama/LICENSE-llama.cpp; from ${b.source})`
        } catch {
          return 'llama.cpp  not bundled in this build'
        }
      })(),
      '',
      ...sections,
      '',
    ].join('\n'),
  )
}
