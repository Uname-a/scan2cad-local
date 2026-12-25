// SPDX-License-Identifier: AGPL-3.0-only
// The slicers on this computer, to open a finished part in: OrcaSlicer,
// Bambu Studio, QIDI Studio, PrusaSlicer and UltiMaker Cura, where they install by
// default (Windows), or on the PATH and as Flatpaks (Linux).

const fs = require('node:fs')
const path = require('node:path')
const { newestFirst } = require('./cadapps.cjs')

const WINDOWS = [
  { id: 'orca', name: 'OrcaSlicer', paths: ['OrcaSlicer\\orca-slicer.exe'] },
  { id: 'bambu', name: 'Bambu Studio', paths: ['Bambu Studio\\bambu-studio.exe'] },
  { id: 'qidi', name: 'QIDI Studio', paths: ['QIDIStudio\\qidi-studio.exe'] },
  { id: 'prusa', name: 'PrusaSlicer', paths: ['Prusa3D\\PrusaSlicer\\prusa-slicer.exe'] },
]
const LINUX = [
  { id: 'orca', name: 'OrcaSlicer', bins: ['orca-slicer', 'OrcaSlicer'], flatpak: 'io.github.softfever.OrcaSlicer' },
  { id: 'bambu', name: 'Bambu Studio', bins: ['bambu-studio'], flatpak: 'com.bambulab.BambuStudio' },
  { id: 'prusa', name: 'PrusaSlicer', bins: ['prusa-slicer'], flatpak: 'com.prusa3d.PrusaSlicer' },
  { id: 'cura', name: 'UltiMaker Cura', bins: ['cura', 'UltiMaker-Cura'], flatpak: 'com.ultimaker.cura' },
]

const exists = (f) => {
  try {
    return fs.statSync(f).isFile()
  } catch {
    return false
  }
}

/** [{ id, name, exe }]: what is installed. env and fsx for tests. */
function findSlicers({ platform = process.platform, env = process.env, isFile = exists, listDir = (d) => fs.readdirSync(d) } = {}) {
  const found = []
  if (platform === 'win32') {
    const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, 'Programs')].filter(Boolean)
    for (const s of WINDOWS) {
      const exe = roots.flatMap((r) => s.paths.map((p) => path.win32.join(r, p))).find(isFile)
      if (exe) found.push({ id: s.id, name: s.name, exe })
    }
    // Cura installs under a folder named for its version: the newest.
    for (const r of roots) {
      let dirs
      try {
        dirs = listDir(r).filter((d) => /^UltiMaker Cura \d/i.test(d)).sort(newestFirst)
      } catch {
        continue
      }
      const exe = dirs.map((d) => path.win32.join(r, d, 'UltiMaker-Cura.exe')).find(isFile)
      if (exe) {
        found.push({ id: 'cura', name: 'UltiMaker Cura', exe })
        break
      }
    }
    return found
  }
  if (platform === 'linux') {
    const dirs = (env.PATH ?? '').split(':').filter(Boolean)
    const flatpaks = ['/var/lib/flatpak/exports/bin', env.HOME && path.posix.join(env.HOME, '.local/share/flatpak/exports/bin')].filter(Boolean)
    for (const s of LINUX) {
      const exe = dirs.flatMap((d) => s.bins.map((b) => path.posix.join(d, b))).find(isFile) || flatpaks.map((d) => path.posix.join(d, s.flatpak)).find(isFile)
      if (exe) found.push({ id: s.id, name: s.name, exe })
    }
  }
  return found
}

module.exports = { findSlicers }
