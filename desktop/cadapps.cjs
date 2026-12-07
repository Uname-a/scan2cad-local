// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The CAD programs on this computer, to open a finished part's STEP in (AUDIT
// U14), found the way the slicers are (slicers.cjs): FreeCAD and SolidWorks
// where they install by default (Windows), FreeCAD on the PATH or as a
// Flatpak (Linux), and Fusion by its launcher. FreeCAD and SolidWorks take the
// file on their command line; Fusion has none, and opens a file handed to its
// fusion360:// link (Autodesk's "Opening files from a web page").

const fs = require('node:fs')
const path = require('node:path')

/** Fusion's launcher sits in a folder of this fixed name; its other folders change with each update. */
const FUSION_LAUNCHER = ['Autodesk', 'webdeploy', 'production', '6a0c9611291d45bb9226980209917c3d', 'FusionLauncher.exe']

const exists = (f) => {
  try {
    return fs.statSync(f).isFile()
  } catch {
    return false
  }
}

/** "FreeCAD 1.1" after "FreeCAD 1.0" after "FreeCAD 0.21": by the numbers in the name. */
function newestFirst(a, b) {
  const n = (s) => (s.match(/\d+/g) ?? []).map(Number)
  const [x, y] = [n(a), n(b)]
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0)
  return 0
}

/** [{ id, name, exe, how }]: what is installed. how: 'args' (the file on its command line) or 'fusion' (its link). env and fs for tests. */
function findCadApps({ platform = process.platform, env = process.env, isFile = exists, listDir = (d) => fs.readdirSync(d) } = {}) {
  const found = []
  if (platform === 'win32') {
    const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, 'Programs')].filter(Boolean)
    // FreeCAD installs under a folder named for its version: the newest.
    const freecad = roots
      .flatMap((r) => {
        try {
          return listDir(r)
            .filter((d) => /^FreeCAD\b/i.test(d))
            .map((d) => ({ d, exe: path.win32.join(r, d, 'bin', 'freecad.exe') }))
        } catch {
          return []
        }
      })
      .sort((a, b) => newestFirst(a.d, b.d))
      .find((c) => isFile(c.exe))
    if (freecad) found.push({ id: 'freecad', name: 'FreeCAD', exe: freecad.exe, how: 'args' })
    const fusion = env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, ...FUSION_LAUNCHER)
    if (fusion && isFile(fusion)) found.push({ id: 'fusion', name: 'Fusion', exe: fusion, how: 'fusion' })
    const sw = roots.map((r) => path.win32.join(r, 'SOLIDWORKS Corp', 'SOLIDWORKS', 'SLDWORKS.exe')).find(isFile)
    if (sw) found.push({ id: 'solidworks', name: 'SOLIDWORKS', exe: sw, how: 'args' })
    return found
  }
  if (platform === 'linux') {
    const dirs = (env.PATH ?? '').split(':').filter(Boolean)
    const flatpaks = ['/var/lib/flatpak/exports/bin', env.HOME && path.posix.join(env.HOME, '.local/share/flatpak/exports/bin')].filter(Boolean)
    const exe = dirs.flatMap((d) => ['freecad', 'FreeCAD'].map((b) => path.posix.join(d, b))).find(isFile) || flatpaks.map((d) => path.posix.join(d, 'org.freecad.FreeCAD')).find(isFile)
    if (exe) found.push({ id: 'freecad', name: 'FreeCAD', exe, how: 'args' })
  }
  return found
}

/** The link that hands a file on this computer to Fusion: its full path, encoded. */
const fusionLink = (file) => `fusion360://host/?command=open&file=${encodeURIComponent(file)}`

module.exports = { findCadApps, fusionLink, newestFirst }
