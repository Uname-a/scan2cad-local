// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Fetch the pinned llama.cpp build (llama-release.json) for the installers:
// download from the project's GitHub release, check the SHA-256, unpack into
// vendor/llama/<platform>/. Already there and matching: nothing to do.
//
//   node scripts/fetch-llama.mjs              this computer's platform
//   node scripts/fetch-llama.mjs win-x64 linux-x64

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rel = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'llama-release.json'), 'utf8'))
const here = `${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : [here]

/** llama.cpp's own MIT licence at the pinned tag: the release archives do not carry it. */
async function licence(dest) {
  const out = path.join(dest, 'LICENSE-llama.cpp')
  if (fs.existsSync(out) && crypto.createHash('sha256').update(fs.readFileSync(out)).digest('hex') === rel.licenseFile.sha256) return
  const url = `https://raw.githubusercontent.com/${rel.repo}/${rel.build}/${rel.licenseFile.path}`
  const buf = Buffer.from(await (await fetch(url)).arrayBuffer())
  const sha = crypto.createHash('sha256').update(buf).digest('hex')
  if (sha !== rel.licenseFile.sha256) throw new Error(`llama.cpp's LICENSE at ${rel.build} does not match the pinned SHA-256.`)
  fs.writeFileSync(out, buf)
}

for (const plat of wanted) {
  const f = rel.files[plat]
  if (!f) throw new Error(`No llama.cpp build pinned for ${plat} (have: ${Object.keys(rel.files).join(', ')}).`)
  const dest = path.join(root, 'vendor', 'llama', plat)
  // Linux and macOS archives hold symlinked libraries, which Windows cannot unpack.
  if (process.platform === 'win32' && !plat.startsWith('win')) {
    throw new Error(`Fetch the ${plat} build on that platform; from Windows, scripts/build-linux-docker.ps1 does it in its container.`)
  }
  const stamp = path.join(dest, 'BUILD.json')
  if (fs.existsSync(stamp) && JSON.parse(fs.readFileSync(stamp, 'utf8')).sha256 === f.sha256) {
    await licence(dest)
    console.log(`${plat}: llama.cpp ${rel.build} already in place`)
    continue
  }
  const url = `https://github.com/${rel.repo}/releases/download/${rel.build}/${f.name}`
  console.log(`${plat}: downloading ${f.name} (${(f.size / 1e6).toFixed(1)} MB)`)
  const res = await fetch(url, { redirect: 'follow' })
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  const sha = crypto.createHash('sha256').update(buf).digest('hex')
  if (sha !== f.sha256) throw new Error(`${f.name}: SHA-256 ${sha} does not match the pinned ${f.sha256}. Not using it.`)
  fs.rmSync(dest, { recursive: true, force: true })
  fs.mkdirSync(dest, { recursive: true })
  const archive = path.join(dest, f.name)
  fs.writeFileSync(archive, buf)
  // bsdtar (Windows 10+, macOS) unpacks .zip and .tar.gz; on Windows use its own tar.exe, not a GNU tar
  // an MSYS shell put first on the PATH. GNU tar (Linux) gets unzip for a .zip.
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar'
  const r = f.name.endsWith('.zip') && process.platform === 'linux' ? spawnSync('unzip', ['-q', archive, '-d', dest], { stdio: 'inherit' }) : spawnSync(tar, ['-xf', archive, '-C', dest], { stdio: 'inherit' })
  if (r.status !== 0) throw new Error(`Could not unpack ${f.name}`)
  fs.rmSync(archive)
  // Some archives nest everything in one folder: lift it up.
  const entries = fs.readdirSync(dest)
  if (entries.length === 1 && fs.statSync(path.join(dest, entries[0])).isDirectory()) {
    const inner = path.join(dest, entries[0])
    for (const e of fs.readdirSync(inner)) fs.renameSync(path.join(inner, e), path.join(dest, e))
    fs.rmdirSync(inner)
  }
  const exe = process.platform === 'win32' || plat.startsWith('win') ? 'llama-server.exe' : 'llama-server'
  if (!fs.existsSync(path.join(dest, exe))) throw new Error(`${f.name} has no ${exe}`)
  if (!plat.startsWith('win')) fs.chmodSync(path.join(dest, exe), 0o755)
  await licence(dest)
  fs.writeFileSync(stamp, JSON.stringify({ build: rel.build, file: f.name, sha256: f.sha256, backend: f.backend, license: rel.license, source: url }, null, 2))
  console.log(`${plat}: llama.cpp ${rel.build} (${f.backend}) ready in vendor/llama/${plat}`)
}
