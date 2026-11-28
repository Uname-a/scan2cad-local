// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The API reference (docs/api) kept true to the code: every /api/ route the
// service answers, every tool scan2cad-mcp lists with each of its inputs, and
// every option of scan2cad are in it, and its links and anchors resolve.
// A failure names what to add, and where.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { toolList } from '../bin/scan2cad-mcp.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const DOCS = path.resolve(here, '..', '..', 'docs', 'api')
const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
const doc = (name) => read(path.join(DOCS, name))

/** The service's routes: literal paths, and each matched path's words (the first is the route's own name). */
function routes() {
  const src = read(path.resolve(here, '..', 'src', 'service.js'))
  const literal = [...src.matchAll(/\bp === '(\/api\/[^']+)'/g)].map((m) => m[1])
  const matched = [...src.matchAll(/\bp\.match\(\/\^(.*?)\$\/\)/g)].map((m) => {
    const words = m[1]
      .replace(/\[[^\]]*\]/g, ' ') // character classes
      .replace(/\{[\d,]+\}/g, ' ') // counts
      .replace(/\\[a-zA-Z]/g, ' ') // \d, \w
      .replace(/\\./g, '/') // escaped / and .
      .match(/[a-z][a-z0-9-]*/gi)
      .filter((w) => w.length >= 3 && w !== 'api' && w !== 'jobs')
    return { source: m[1], words }
  })
  return { literal, matched }
}

test('every /api/ route the service answers is in http.md', () => {
  const http = doc('http.md')
  // The paths as the reference writes them, in code: `GET /api/jobs/{id}/regions`.
  const spans = [...http.matchAll(/`([^`]*\/api[^`]*)`/g)].map((m) => m[1]).join('\n')
  const { literal, matched } = routes()
  assert.ok(literal.length > 30 && matched.length > 30, 'the routes were not found in service.js: has routes() there changed shape?')
  const missing = []
  for (const p of literal) if (!new RegExp(`${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w/-])`).test(spans)) missing.push(p)
  for (const { source, words } of matched) {
    if (!words.length) continue
    if (!spans.includes(`/${words[0]}`)) missing.push(`${source} (its name, /${words[0]}, in a path)`)
    for (const w of words.slice(1)) if (!http.includes(w)) missing.push(`${source} (the word ${w})`)
  }
  assert.deepEqual(missing, [], `Add these routes to docs/api/http.md:\n${missing.join('\n')}`)
})

test('every tool scan2cad-mcp lists, and each of its inputs, is in mcp.md', () => {
  const mcp = doc('mcp.md')
  const missing = []
  for (const tool of toolList()) {
    const at = mcp.indexOf(`### \`${tool.name}\``)
    if (at < 0) {
      missing.push(`${tool.name}: a section "### \`${tool.name}\`"`)
      continue
    }
    const rest = mcp.slice(at + 4)
    const section = rest.slice(0, rest.search(/\n##+ /) + 1 || undefined)
    for (const input of Object.keys(tool.inputSchema?.properties ?? {})) if (!section.includes(`\`${input}\``)) missing.push(`${tool.name}: its input \`${input}\``)
  }
  assert.deepEqual(missing, [], `Add to docs/api/mcp.md:\n${missing.join('\n')}`)
})

test('every option of scan2cad is in cli.md', () => {
  const src = read(path.resolve(here, '..', 'bin', 'scan2cad.mjs'))
  const help = src.match(/const HELP = `([\s\S]*?)`\n/)?.[1]
  assert.ok(help, 'HELP was not found in scan2cad.mjs')
  const cli = doc('cli.md')
  const options = [...new Set(help.match(/(?<![\w-])--[a-z][a-z-]*/g))]
  const commands = ['diagnostics', 'queue', 'pause', 'resume', 'cleanup'].filter((c) => help.includes(`scan2cad ${c}`))
  const missing = [...options.filter((o) => !cli.includes(`\`${o}`)), ...commands.filter((c) => !cli.includes(`scan2cad ${c}`)).map((c) => `scan2cad ${c}`)]
  assert.deepEqual(missing, [], `Add to docs/api/cli.md:\n${missing.join('\n')}`)
})

/** A heading's anchor as GitHub makes it; repeats numbered. */
function anchors(text) {
  const seen = new Map()
  const out = new Set()
  for (const m of text.replace(/```[\s\S]*?```/g, '').matchAll(/^#{1,6} (.+)$/gm)) {
    const slug = m[1].toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-')
    const n = seen.get(slug) ?? 0
    seen.set(slug, n + 1)
    out.add(n ? `${slug}-${n}` : slug)
  }
  return out
}

test('the reference\'s links and anchors resolve', () => {
  const broken = []
  for (const name of fs.readdirSync(DOCS).filter((f) => f.endsWith('.md'))) {
    const text = doc(name)
    for (const m of text.replace(/```[\s\S]*?```/g, '').matchAll(/\]\(([^)\s]+)\)/g)) {
      const link = m[1]
      if (/^[a-z]+:/i.test(link)) continue
      const [file, anchor] = link.split('#')
      const target = file ? path.resolve(DOCS, file) : path.join(DOCS, name)
      if (!fs.existsSync(target)) {
        broken.push(`${name}: ${link} (no such file)`)
        continue
      }
      if (anchor && target.endsWith('.md') && !anchors(read(target)).has(anchor)) broken.push(`${name}: ${link} (no such heading)`)
    }
  }
  assert.deepEqual(broken, [], broken.join('\n'))
})
