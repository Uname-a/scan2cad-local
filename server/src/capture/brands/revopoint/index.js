// SPDX-License-Identifier: AGPL-3.0-only
// The Revopoint scanner add-on (docs/scanner-addons.md): what the core needs
// from Revopoint and Revo Scan 6, and nothing more. Its readers are beside it:
// project.js (the projects Revo Scan keeps) and frames.js (the frames it
// saves, for this app's own fusion, CAPTURE.md Y18 and Y19).

import path from 'node:path'
import { mark } from '../../../../public/i18n.js'
import { openFrames } from './frames.js'
import { openLink } from './device.js'
import * as camera from './camera.js'
import { defaultProjectsFolder, globalFrameIn, ID, KNOWN_VERSIONS, markerDots, markerList, markerSizeIn, readProject, revoxIn, serialIn } from './project.js'

/** @type {import('../../addons.js').Brand} */
export default {
  id: ID,
  name: mark('Revopoint scanner'),
  software: 'Revo Scan',
  about: mark('Revo Scan 6’s scans taken straight into the app, with what each was scanned with: its point distance, its markers, its scanner’s calibration'),
  knownVersions: KNOWN_VERSIONS,
  defaultFolder: defaultProjectsFolder,
  // A folder is a project when it holds a .revox; that file changes whenever Revo Scan saves the project.
  projectStamp: revoxIn,
  readProject,
  markerSize: (project) => (project.markers ? markerSizeIn(project.markers) : null),
  // To clean, the project's marker list goes in under the scan's own name, so the cleanup takes it as that scan's
  // (cloud/markerfile.js); a global-marker project's frame with it, under a name of no scan's, which makes it the frame.
  companions: (project, scan, purpose) => {
    if (purpose !== 'clean') return []
    const frame = globalFrameIn(project.dir)
    return [...(project.markers ? [[project.markers, `${path.basename(scan.file, path.extname(scan.file))}.mkf`]] : []), ...(frame ? [[frame, 'global-markers.mkf']] : [])]
  },
  // A part scanned in pieces (CAPTURE.md Y14): the markers each scan saw, and the frame it was scanned on.
  markersOf: (project) => markerList(project.markers),
  frameOf: (project) => markerList(globalFrameIn(project.dir)),
  // The marker layout checked (CAPTURE.md Y66): the markers its scan saw, with the normals Revo Scan keeps for them.
  markerDotsOf: (project) => markerDots(project.markers),
  modeWords: (c, t) => (Number.isInteger(c.modeCode) ? t(mark('line type {n}'), { n: c.modeCode }) : null),
  ownWords: (c, t) => [c.own?.accuracy != null ? t(mark('accuracy {n}'), { n: c.own.accuracy }) : null, c.own?.surface != null ? t(mark('surface {n}'), { n: c.own.surface }) : null].filter(Boolean),
  serialOf: (project) => serialIn(project.dir),
  openFrames,
  // "Scan with Revo Scan" (CAPTURE.md Y12): where its installer registered it, else its default folder.
  program: {
    name: 'Revo Scan 6',
    file: 'RevoScan6.exe',
    registered: /^Revo Scan 6\b/i,
    folders: (env) => [env.ProgramFiles && path.win32.join(env.ProgramFiles, 'Revo Scan 6')].filter(Boolean),
  },
  // The scanner's temperature once a minute, and its calibration's (CAPTURE.md Y88): device.js, through its helper.
  device: { open: (opts) => openLink(opts) },
  // Its depth camera read live, as Revo Scan left the scanner, with nothing sent (CAPTURE.md Y108, Y109): camera.js.
  camera: { USB: camera.USB, MODES: camera.MODES, headOf: camera.headOf, buttonPresses: camera.buttonPresses, likelyMode: camera.likelyMode },
}
