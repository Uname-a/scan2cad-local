// SPDX-License-Identifier: AGPL-3.0-only
// The folders the desktop app gives its service, apart from Electron so that they can be tested
// (server/test/folders.test.js): the engine's, the app's own files', the data's and the model runner's.

const path = require('node:path')

/**
 * { engine, root, data, llama }: what SCANLOCAL_ENGINE_DIR, SCANLOCAL_ROOT, SCANLOCAL_DATA_DIR and SCANLOCAL_LLAMA_DIR
 * are set to for the service; llama null: left unset, the service finds the checkout's own (vendor/llama).
 * Run from the sources, a value already set is kept, as the service run alone keeps it (server/src/config.js): that is
 * how a developer runs the app on another engine checkout. Installed, they are always the app's own: an installed app
 * loads no code, and runs no model runner, from where an environment variable says.
 */
function appFolders({ packaged, env, resources, documents }) {
  const given = (name) => (!packaged && env[name] ? path.resolve(env[name]) : null)
  const root = given('SCANLOCAL_ROOT') ?? resources
  return {
    engine: given('SCANLOCAL_ENGINE_DIR') ?? path.join(root, 'engine'),
    root,
    data: given('SCANLOCAL_DATA_DIR') ?? path.join(documents, 'Scan2CAD'),
    llama: given('SCANLOCAL_LLAMA_DIR') ?? (packaged ? path.join(resources, 'llama') : null),
  }
}

module.exports = { appFolders }
