// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Where everything lives. The workspace root is the folder above server/;
// every path can be moved with an environment variable so tests run in a
// scratch folder without touching real jobs or keys.

import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

export const ROOT = process.env.SCANLOCAL_ROOT || path.resolve(here, '..', '..')
export const ENGINE_DIR = process.env.SCANLOCAL_ENGINE_DIR || path.join(ROOT, 'engine')
/** An engine folder's built page and its agent server: the bundled one's, or an installed engine update's (enginepack.js). */
export const engineDist = (dir) => path.join(dir, 'dist')
export const mcpBin = (dir) => path.join(dir, 'mcp', 'bin', 'banana-scan-mcp.js')
export const ENGINE_DIST = engineDist(ENGINE_DIR)
export const MCP_BIN = mcpBin(ENGINE_DIR)
export const DATA_DIR = process.env.SCANLOCAL_DATA_DIR || ROOT
export const JOBS_DIR = process.env.SCANLOCAL_JOBS_DIR || path.join(DATA_DIR, 'jobs')
export const INBOX_DIR = process.env.SCANLOCAL_INBOX_DIR || path.join(DATA_DIR, 'inbox')
/** Keys, the engine token and the browser profile: per user, never in a shared folder. */
export const CONFIG_DIR = process.env.SCANLOCAL_CONFIG_DIR || path.join(DATA_DIR, 'config')
export const SETTINGS_FILE = path.join(CONFIG_DIR, 'settings.json')
export const MCP_CONFIG_DIR = path.join(CONFIG_DIR, 'mcp')
/** Where the engine puts a file no path was given for: a scratch folder of its own, emptied as it ages (engine.js). */
export const ENGINE_OUT_DIR = path.join(CONFIG_DIR, 'engine-out')
export const BROWSER_PROFILE = path.join(CONFIG_DIR, 'browser-profile')
export const PUBLIC_DIR = path.resolve(here, '..', 'public')

/** The bundled model runner (llama.cpp's llama-server) for this platform:
 *  vendor/llama/<platform> in a checkout (scripts/fetch-llama.mjs), resources/llama in the app. */
export const PLATFORM = `${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`
export const LLAMA_DIR = process.env.SCANLOCAL_LLAMA_DIR || path.join(ROOT, 'vendor', 'llama', PLATFORM)
/** Downloaded models: gigabytes each, so never in a roaming profile. */
export const MODELS_DIR = process.env.SCANLOCAL_MODELS_DIR || path.join(DATA_DIR, 'models')
/** Engines installed by an engine update (enginepack.js): the desktop app keeps them beside the models, never in its install folder. */
export const ENGINES_DIR = process.env.SCANLOCAL_ENGINES_DIR || path.join(DATA_DIR, 'engines')

/** Loopback only: the service, the engine's port and the browser's debug
 *  port are never reachable from another machine. */
export const HOST = '127.0.0.1'
export const PORT = Number(process.env.SCANLOCAL_PORT || 8470)
export const ENGINE_PORT = Number(process.env.SCANLOCAL_ENGINE_PORT || 7417)
export const CDP_PORT = Number(process.env.SCANLOCAL_CDP_PORT || 9433)
