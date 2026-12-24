// SPDX-License-Identifier: AGPL-3.0-only
// The folders the desktop app gives its service, apart from Electron so that they can be tested
// (server/test/folders.test.js): the engine's, the app's own files' and the data's.

const path = require('node:path')

/**
 * { engine, root, data }: what SCANLOCAL_ENGINE_DIR, SCANLOCAL_ROOT and SCANLOCAL_DATA_DIR are set to for the service.
 * Run from the sources, a value already set is kept, as the service run alone keeps it (server/src/config.js): that is
 * how a developer runs the app on another engine checkout. Installed, they are always the app's own: an installed app
 * loads no code from where an environment variable says.
 */
function appFolders({ packaged, env, resources, documents }) {
  const given = (name) => (!packaged && env[name] ? path.resolve(env[name]) : null)
  const root = given('SCANLOCAL_ROOT') ?? resources
  return {
    engine: given('SCANLOCAL_ENGINE_DIR') ?? path.join(root, 'engine'),
    root,
    data: given('SCANLOCAL_DATA_DIR') ?? path.join(documents, 'Scan2CAD'),
  }
}

module.exports = { appFolders }
