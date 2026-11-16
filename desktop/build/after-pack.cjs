// SPDX-License-Identifier: AGPL-3.0-only
// electron-builder leaves node_modules out of extraResources whatever the
// filter says. The service and the engine's agent server run from
// resources/ as plain Node, so their dependencies are copied in here.
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..', '..')
const COPIES = [
  ['server/node_modules', 'server/node_modules'],
  ['engine/mcp/node_modules', 'engine/mcp/node_modules'],
]
const SKIP = /[\\/](test|tests|__tests__|\.github|docs?|examples?)[\\/]|\.(map|md|ts)$/i

exports.default = async function afterPack(context) {
  const resources = context.electronPlatformName === 'darwin'
    ? path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
    : path.join(context.appOutDir, 'resources')
  for (const [from, to] of COPIES) {
    const src = path.join(root, from)
    const dst = path.join(resources, to)
    if (!fs.existsSync(src)) throw new Error(`Missing ${src}: run the setup script first.`)
    fs.rmSync(dst, { recursive: true, force: true })
    fs.cpSync(src, dst, {
      recursive: true,
      dereference: true,
      // Keep type declarations' siblings small; never drop a .js file.
      filter: (p) => !(SKIP.test(p) && !p.endsWith('.js') && !p.endsWith('.json') && fs.statSync(p).isFile()),
    })
  }
}
