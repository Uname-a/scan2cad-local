// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Help › What's new (ROADMAP C6): the CHANGELOG's section for the version
// running, read from the CHANGELOG.md that ships beside the server (the
// desktop app's resources; the repository's root in development).

import fs from 'node:fs'
import path from 'node:path'

export const CHANGELOG_FILE = path.resolve(import.meta.dirname, '..', '..', 'CHANGELOG.md')

/**
 * A version's section of a changelog: its heading's date and its items, as
 * { version, date, items: [markdown text] }; the Unreleased section when the
 * version has none of its own (a build from dev). Null when there is neither.
 */
export function sectionOf(text, version) {
  const lines = String(text ?? '').split(/\r?\n/)
  const find = (re) => lines.findIndex((l) => re.test(l))
  const esc = String(version).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  let at = find(new RegExp(`^## ${esc}(\\s|$)`))
  if (at < 0) at = find(/^## Unreleased\b/)
  if (at < 0) return null
  const head = lines[at].replace(/^##\s*/, '')
  const date = head.match(/—\s*(\d{4}-\d{2}-\d{2})/)?.[1] ?? null
  const items = []
  for (const l of lines.slice(at + 1)) {
    if (/^## /.test(l)) break
    if (/^- /.test(l)) items.push(l.slice(2))
    else if (/^\s+\S/.test(l) && items.length) items[items.length - 1] += ` ${l.trim()}`
  }
  return { version: head.split(/\s/)[0], date, items }
}

/** This version's section, or null when the changelog is not there. */
export function whatsNew(version, file = CHANGELOG_FILE) {
  try {
    return sectionOf(fs.readFileSync(file, 'utf8'), version)
  } catch {
    return null
  }
}
