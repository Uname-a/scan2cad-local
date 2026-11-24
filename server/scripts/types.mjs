#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// Types (PLAN QA-3): TypeScript reads the JSDoc the code carries and checks the
// calls between the settings, the queue, the service and the desktop shell.
// It warns and never fails: what it finds is listed, the files it was asked
// about only, not what they import.
//   npm --prefix server run types
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const server = ['settings.js', 'settingsio.js', 'jobs.js', 'service.js'].map((f) => `server/src/${f}`)
const desktop = fs.readdirSync(path.join(root, 'desktop')).filter((f) => f.endsWith('.cjs')).map((f) => `desktop/${f}`)
const files = [...server, ...desktop]

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2c-types-'))
try {
  // Electron's own types are not installed for the service's tests: it is taken as untyped.
  fs.writeFileSync(path.join(dir, 'shims.d.ts'), "declare module 'electron'\ndeclare namespace NodeJS { interface Process { resourcesPath: string } }\n")
  const at = (f) => path.join(root, f).replaceAll('\\', '/')
  fs.writeFileSync(
    path.join(dir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { allowJs: true, checkJs: true, noEmit: true, strict: false, skipLibCheck: true, target: 'ES2024', lib: ['ES2024', 'ESNext', 'DOM'], module: 'NodeNext', moduleResolution: 'NodeNext', maxNodeModuleJsDepth: 0, types: ['node'], typeRoots: [at('server/node_modules/@types')] },
      files: [path.join(dir, 'shims.d.ts').replaceAll('\\', '/'), ...files.map(at)],
    }),
  )
  const tsc = spawnSync(process.execPath, [path.join(root, 'server/node_modules/typescript/bin/tsc'), '-p', dir, '--pretty', 'false'], { cwd: root, encoding: 'utf8', maxBuffer: 64e6 })
  if (tsc.error || /error TS(5\d{3}|18003)/.test(tsc.stdout ?? '')) {
    console.error(`The type check could not run: ${tsc.error?.message ?? tsc.stdout}`)
    process.exitCode = 1
  } else {
    const found = []
    for (const line of tsc.stdout.split(/\r?\n/)) {
      const m = line.match(/^(.*?)\((\d+),(\d+)\): error (TS\d+): (.*)$/)
      if (!m) continue
      const file = path.relative(root, path.resolve(root, m[1])).replaceAll('\\', '/')
      if (files.includes(file)) found.push({ file, line: m[2], code: m[4], text: m[5] })
    }
    for (const f of found) console.log(process.env.GITHUB_ACTIONS ? `::warning file=${f.file},line=${f.line}::${f.code}: ${f.text}` : `${f.file}:${f.line} ${f.code}: ${f.text.slice(0, 200)}`)
    console.log(`${found.length} type warnings in ${files.length} files`)
  }
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}
