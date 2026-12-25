// SPDX-License-Identifier: AGPL-3.0-only
// After electron-builder lays out the app:
// - copy in the service's and the engine's agent-server node_modules
//   (electron-builder leaves node_modules out of extraResources whatever the
//   filter says, and both run from resources/ as plain Node), never dropping a
//   package's licence or notice file;
// - check the Revopoint add-on's helper came (resources/revopoint-hid), with its udev rule on Linux, the
//   camera reader (resources/camera-reader) and the graphics card helper (resources/capture-helper);
// - list every bundled package with its version and licence
//   (resources/THIRD-PARTY-NOTICES.txt);
// - ship Banana Scan's complete source for the exact commit built
//   (resources/engine-source.zip, resources/ENGINE-SOURCE.txt) and its licence
//   (resources/engine/LICENSE): it is AGPL-3.0, and whoever gets the app gets
//   its source. A build refuses to run from an engine with uncommitted changes,
//   since that source would not match;
// - ship the app's own source the same way (resources/app-source.zip,
//   resources/APP-SOURCE.txt): it is AGPL-3.0 too (LICENSE, COMMERCIAL.md).
const fs = require('node:fs')
const os = require('node:os')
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

// The app's own source, which goes with every build as the engine's does: what builds, runs and changes the app.
// Planning and audit papers stay behind, each by name. A tracked file under neither list stops the build (and
// server/test/appsource.test.js), so nothing reaches a client, or is kept from one, without being named here.
const SOURCE = [
  'server/', 'desktop/', 'scripts/', 'native/', '.github/',
  'docs/api/', 'docs/architecture.md', 'docs/calibration-bar.md', 'docs/calibration-bar.svg', 'docs/calibration-bar-posts.svg',
  'docs/engine-updates.md', 'docs/scanner-addons.md', 'docs/updates.md',
  '.gitattributes', '.gitignore', 'CHANGELOG.md', 'COMMERCIAL.md', 'FEATURES.md', 'LICENSE', 'NOTICE.md', 'README.md', 'SECURITY.md',
  'engine.json', 'eslint.config.mjs',
]
const PAPERS = [
  'AUDIT-2026-11-30.md', 'AUDIT.md', 'CAPTURE.md', 'CLEANUP.md', 'DESIGN_AUDIT.md', 'GPU.md', 'PARITY.md', 'PLAN.md', 'ROADMAP.md', 'SCANRULER-0.15.md', 'STUDIO.md',
  'docs/capture-cloudclean.md', 'docs/capture-frames-file.md', 'docs/capture-requirements.md', 'docs/capture-usb.md', 'docs/cleanup-measurements.md', 'docs/licensing-plan.md', 'docs/studio-tools.md',
]
const under = (list, f) => list.some((p) => (p.endsWith('/') ? f.startsWith(p) : f === p))

/** The tracked files that neither list names. */
function unlistedSource(tracked) {
  return tracked.filter((f) => !under(SOURCE, f) && !under(PAPERS, f))
}
exports.unlistedSource = unlistedSource

/**
 * The app's source as it stands in a checkout: the commit's files under SOURCE, with what is changed or new there
 * and not ignored, since the build packs the folders as they are. Gathered through an index of its own, so the
 * checkout's index is left alone; the zip's text files are as the repository stores them, whatever the computer.
 */
function appSource(repo = root) {
  const index = path.join(os.tmpdir(), `s2c-app-source-${process.pid}-${Date.now()}.index`)
  const run = (args, env) => execFileSync('git', ['-C', repo, ...args], { encoding: 'buffer', maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], env: env ?? process.env })
  const own = { ...process.env, GIT_INDEX_FILE: index }
  const names = (buf) => buf.toString('utf8').split('\0').filter(Boolean)
  let commit
  try {
    commit = run(['rev-parse', 'HEAD']).toString().trim()
  } catch (e) {
    throw new Error(
      `The app's own source could not be read from git in ${repo} (${String(e.stderr || e.message).trim().split('\n')[0]}). It goes with every build that is given to anyone. ` +
        'For a build you keep to yourself, from a checkout git cannot read here (a worktree inside Docker, say), set SCAN2CAD_NO_APP_SOURCE=1.',
      { cause: e },
    )
  }
  const unlisted = unlistedSource(names(run(['ls-files', '-z'])))
  if (unlisted.length) {
    throw new Error(`Say in desktop/build/after-pack.cjs whether these go into the app's source zip (SOURCE) or stay behind (PAPERS):\n${unlisted.join('\n')}`)
  }
  const paths = SOURCE.map((p) => p.replace(/\/$/, '')).filter((p) => fs.existsSync(path.join(repo, p)))
  try {
    run(['read-tree', 'HEAD'], own)
    run(['add', '-A', '--', ...paths], own)
    const tree = run(['write-tree'], own).toString().trim()
    const changed = names(run(['diff-tree', '-r', '--name-only', '-z', 'HEAD', tree]))
    const zip = run(['-c', 'core.autocrlf=false', 'archive', '--format=zip', `--prefix=scan2cad-local-${commit.slice(0, 7)}/`, tree, '--', ...paths])
    return { commit, changed, zip }
  } finally {
    fs.rmSync(index, { force: true })
    fs.rmSync(`${index}.lock`, { force: true })
  }
}
exports.appSource = appSource

/** What resources/APP-SOURCE.txt says. `source` null: a build made without it (SCAN2CAD_NO_APP_SOURCE=1). */
function appSourceNote(source) {
  const head = [
    'Scan2CAD Local is free software under the GNU Affero General Public License v3',
    '(LICENSE, beside this file). Commercial licences are available (COMMERCIAL.md).',
    '',
  ]
  if (!source) return [...head, "This build was made without the app's source: a test build, not one to pass on.", ''].join('\n')
  return [
    ...head,
    `Version in this app: commit ${source.commit}${source.changed.length ? `, with ${source.changed.length} files changed or added since and not yet committed` : ''}`,
    'Its source: app-source.zip, beside this file. The service, the desktop shell, the',
    'native helpers, the scripts that build them and the tests, as this build was made',
    'from them. Banana Scan, the engine, has its own: ENGINE-SOURCE.txt.',
    '',
  ].join('\n')
}
exports.appSourceNote = appSourceNote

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

/**
 * The graphics card helper (CAPTURE.md Y55), which fuses a scan on an NVIDIA card: here, built from its source as it
 * is, and with nothing of NVIDIA's in it. NVIDIA's CUDA run-time may not be put under an open-source licence, which the
 * helper is under (NOTICE.md), so a helper built with it linked in (as they were until 24 December 2026) is refused.
 */
function checkCaptureHelper(resources, platform, repo = root) {
  if (platform !== 'win32' && platform !== 'linux') return
  const exe = platform === 'win32' ? 's2c-capture.exe' : 's2c-capture'
  const shipped = path.join(resources, 'capture-helper', exe)
  const dir = path.join(repo, 'native', 'capture-helper')
  const built = path.join(dir, 'build', exe)
  if (!fs.existsSync(shipped)) throw new Error(`The graphics card helper is not in the build (${shipped}): run node scripts/build-capture-helper.mjs first.`)
  if (fs.existsSync(built) && ['s2c-capture.cpp', 's2c-capture.h', 's2c-capture.ptx'].some((f) => fs.statSync(built).mtimeMs < fs.statSync(path.join(dir, f)).mtimeMs)) {
    throw new Error('The graphics card helper is older than its source: run node scripts/build-capture-helper.mjs again.')
  }
  if (fs.readFileSync(shipped).includes('cudart')) throw new Error("The graphics card helper has NVIDIA's CUDA run-time in it, which may not go with this app: run node scripts/build-capture-helper.mjs again.")
  if (platform === 'linux') fs.chmodSync(shipped, 0o755)
}
exports.checkCaptureHelper = checkCaptureHelper

exports.default = async function afterPack(context) {
  const resources = context.electronPlatformName === 'darwin'
    ? path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
    : path.join(context.appOutDir, 'resources')
  checkRevopointHelper(resources, context.electronPlatformName)
  checkCameraReader(resources, context.electronPlatformName)
  checkCaptureHelper(resources, context.electronPlatformName)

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

  // The app's own source, beside the engine's.
  const own = process.env.SCAN2CAD_NO_APP_SOURCE === '1' ? null : appSource()
  if (own) fs.writeFileSync(path.join(resources, 'app-source.zip'), own.zip)
  else console.warn("  • SCAN2CAD_NO_APP_SOURCE=1: built without the app's source. Not a build to pass on.")
  if (own?.changed.length) console.warn(`  • the app's source zip holds ${own.changed.length} files changed or added since ${own.commit.slice(0, 7)} and not yet committed`)
  fs.writeFileSync(path.join(resources, 'APP-SOURCE.txt'), appSourceNote(own))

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
