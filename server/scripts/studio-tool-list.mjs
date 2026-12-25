// SPDX-License-Identifier: AGPL-3.0-only
// Studio's ribbon in short (public/studiotools.js), written from its own list
// (public/studio/commands.js): the main window, which loads nothing of
// Studio's, names its tools by it. i18n-extract.mjs runs this too; on its own:
//   node scripts/studio-tool-list.mjs
import fs from 'node:fs'

export const FILE = new URL('../public/studiotools.js', import.meta.url)

/** The file as it should be. */
export async function studioTools() {
  // The list stands among parts made for a page.
  globalThis.location ??= { hash: '' }
  if (!globalThis.localStorage) Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null, setItem: () => {} } })
  const { COMMANDS, TABS } = await import('../public/studio/commands.js')
  const tabs = new Map(TABS.map((x) => [x.id, x.label]))
  const q = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
  return `// SPDX-License-Identifier: AGPL-3.0-only
// Written by scripts/studio-tool-list.mjs from studio/commands.js: not edited by hand.
// Studio's tools for both windows: [id, label, the tab it stands on], in English; both are texts of the catalogue.
export const STUDIO_TOOLS = [
${COMMANDS.map((c) => `  [${[c.id, c.label, tabs.get(c.tab) ?? ''].map(q).join(', ')}],`).join('\n')}
]
`
}

export async function writeStudioTools() {
  const text = await studioTools()
  const old = fs.existsSync(FILE) ? fs.readFileSync(FILE, 'utf8') : ''
  if (old.replace(/\r\n/g, '\n') !== text) fs.writeFileSync(FILE, text)
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('scripts/studio-tool-list.mjs')) await writeStudioTools()
