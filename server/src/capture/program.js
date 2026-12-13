// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// A scanner maker's own program, found and started as a person would start it
// (CAPTURE.md Y12): where its installer registered it (Windows' list of
// installed programs), else where it installs by default. It is only started,
// never loaded into this app, changed or taken apart, and never sent a key.
// Nothing here knows any one brand: a brand names its program (addons.js
// Brand program).

import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

/** Where Windows lists installed programs, for this user and for all. */
const UNINSTALL = ['HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall', 'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall', 'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall']

/** A command's output, '' when it fails or takes too long. */
export function runText(cmd, args, timeout = 10000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, out) => resolve(err && !out ? '' : String(out ?? '')))
  })
}

const isFile = (f) => {
  try {
    return fs.statSync(f).isFile()
  } catch {
    return false
  }
}

/** The values of `reg query` output, by key: { key: { name: value } }. */
export function readReg(text) {
  const keys = {}
  let at = null
  for (const line of text.split(/\r?\n/)) {
    if (/^HKEY_/.test(line)) keys[(at = line.trim())] = {}
    else if (at) {
      const m = /^\s+(.+?)\s{4}(REG_\w+)\s{4}(.*)$/.exec(line)
      if (m) keys[at][m[1]] = m[3].trim()
    }
  }
  return keys
}

/** The folders installers registered for programs whose name matches `named`. run: (cmd, args) → output, for tests. */
export async function registeredFolders(named, { run = runText } = {}) {
  const folders = []
  for (const root of UNINSTALL) {
    const keys = readReg(await run('reg', ['query', root, '/s', '/v', 'DisplayName']))
    for (const [key, v] of Object.entries(keys)) {
      if (!named.test(v.DisplayName ?? '')) continue
      const at = readReg(await run('reg', ['query', key, '/v', 'InstallLocation']))[key]?.InstallLocation
      if (at) folders.push(at.replace(/[\\/]+$/, ''))
    }
  }
  return folders
}

/**
 * A brand's program (addons.js Brand program: { name, file, registered, folders }) on this computer: { exe, dir }, or
 * null where it is not installed, or on a system the program has no build for (only Windows here).
 */
export async function findProgram(program, { platform = process.platform, env = process.env, run = runText, exists = isFile } = {}) {
  if (!program || platform !== 'win32') return null
  const dirs = [...(await registeredFolders(program.registered, { run })), ...program.folders(env)]
  for (const dir of dirs) {
    const exe = path.win32.join(dir, program.file)
    // Only the program's own file, in the folder named: a registered path cannot point it elsewhere.
    if (path.win32.basename(exe).toLowerCase() === program.file.toLowerCase() && exists(exe)) return { exe, dir }
  }
  return null
}

/** Whether a program of this file name is running, on this computer, for anyone. */
export async function isRunning(file, { platform = process.platform, run = runText } = {}) {
  if (platform !== 'win32') return false
  const out = await run('tasklist', ['/FI', `IMAGENAME eq ${file}`, '/FO', 'CSV', '/NH'])
  return out.toLowerCase().includes(`"${file.toLowerCase()}"`)
}

/** The program started on its own, in its folder, as a person would start it; it outlives this app. */
export function openProgram({ exe, dir }) {
  const child = spawn(exe, [], { cwd: dir, detached: true, stdio: 'ignore' })
  child.on('error', () => {})
  child.unref()
}
