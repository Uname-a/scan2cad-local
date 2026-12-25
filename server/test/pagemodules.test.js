// SPDX-License-Identifier: AGPL-3.0-only
// The window's parts (public/app.js, app/, tools/, clean/; PLAN QA-2) and Studio's (studio/, started by studio.html;
// STUDIO.md W39) hold together: a name imported that its file does not export, or a file that is not there, stops the
// whole page, which only a browser would otherwise show.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
const files = ['.', 'app', 'tools', 'clean', 'studio'].flatMap((dir) =>
  fs
    .readdirSync(path.join(PUBLIC, dir))
    .filter((f) => f.endsWith('.js'))
    .map((f) => path.join(PUBLIC, dir, f)),
)
const name = (f) => path.relative(PUBLIC, f).replaceAll('\\', '/')
const code = new Map(files.map((f) => [f, fs.readFileSync(f, 'utf8')]))

/** What a file exports, by name. */
function exportsOf(src) {
  const out = new Set()
  for (const m of src.matchAll(/^export (?:async )?(?:function\*?|const|let|class) ([\w$]+)/gm)) out.add(m[1])
  for (const m of src.matchAll(/^export \{([^}]*)\}/gm)) for (const n of m[1].split(',')) if (n.trim()) out.add(n.trim().split(/ as /).at(-1))
  return out
}
/** What it imports: [{ from, names }]. */
function importsOf(file, src) {
  const out = []
  for (const m of src.matchAll(/^import (?:\{([^}]*)\} from )?'(\.[^']+)'/gm)) out.push({ from: path.resolve(path.dirname(file), m[2]), names: (m[1] ?? '').split(',').map((n) => n.trim().split(/ as /)[0]).filter(Boolean) })
  // A worker is started by its address, and loads its own.
  for (const m of src.matchAll(/new URL\('(\.[^']+\.worker\.js)', import\.meta\.url\)/g)) out.push({ from: path.resolve(path.dirname(file), m[1]), names: [] })
  for (const m of src.matchAll(/\bimport\('(\.[^']+)'\)/g)) out.push({ from: path.resolve(path.dirname(file), m[1]), names: [] })
  return out
}

test('every file of the page a file imports is there, and exports what is asked of it', () => {
  let asked = 0
  for (const [file, src] of code)
    for (const { from, names } of importsOf(file, src)) {
      assert.ok(fs.existsSync(from), `${name(file)} imports ${name(from)}, which is not there`)
      if (!code.has(from)) continue // the vendored libraries
      const has = exportsOf(code.get(from))
      for (const n of names) assert.ok(has.has(n), `${name(file)} imports ${n}, which ${name(from)} does not export`)
      asked += names.length
    }
  assert.ok(asked > 500, 'the imports were read')
})

test('what the parts share imports none of them, so whichever is loaded first finds it ready', () => {
  const core = path.join(PUBLIC, 'app', 'core.js')
  for (const { from } of importsOf(core, code.get(core))) assert.equal(path.dirname(from), PUBLIC, `app/core.js imports ${name(from)}`)
})

const inside = (f, ...dirs) => dirs.includes(path.basename(path.dirname(f))) && path.dirname(path.dirname(f)) === PUBLIC
/** Every file a page's start loads, itself with them. */
function loadedFrom(start) {
  const loaded = new Set()
  const load = (f) => {
    if (loaded.has(f) || !code.has(f)) return
    loaded.add(f)
    for (const { from } of importsOf(f, code.get(f))) load(from)
  }
  load(start)
  return loaded
}

test('every part is loaded by the page, and only the page’s own start is in app.js', () => {
  const start = path.join(PUBLIC, 'app.js')
  const loaded = loadedFrom(start)
  // A worker (clean/attrs.worker.js) is started by its address, not imported.
  for (const f of files) if (['app', 'tools', 'clean'].includes(path.basename(path.dirname(f))) && !f.endsWith('.worker.js')) assert.ok(loaded.has(f), `${name(f)} is loaded by nothing`)
  for (const [f, src] of code) if (f !== start) assert.ok(!importsOf(f, src).some((i) => i.from === start), `${name(f)} imports app.js, which starts the page`)
})

test('Studio is a page of its own: every part of it is loaded by studio/main.js, and it and the main window take nothing of each other’s', () => {
  const start = path.join(PUBLIC, 'studio', 'main.js')
  assert.match(fs.readFileSync(path.join(PUBLIC, 'studio.html'), 'utf8'), /<script src="studio\/main\.js" type="module"><\/script>/)
  const loaded = loadedFrom(start)
  // The window its panels can stand in has one small script of its own (X43).
  const beside = path.join(PUBLIC, 'studio', 'panelwindow.js')
  assert.match(fs.readFileSync(path.join(PUBLIC, 'studio-panels.html'), 'utf8'), /<script src="studio\/panelwindow\.js" type="module"><\/script>/)
  const own = files.filter((f) => inside(f, 'studio'))
  assert.ok(own.length > 15, 'its files were read')
  for (const f of own) if (!f.endsWith('.worker.js') && f !== beside) assert.ok(loaded.has(f), `${name(f)} is loaded by nothing`)
  // By any way round: what it shares with the main window stands in public/ itself or in public/mesh/, and takes nothing of either's.
  for (const f of loaded) assert.ok(!inside(f, 'app', 'tools', 'clean') && f !== path.join(PUBLIC, 'app.js'), `Studio loads ${name(f)}, a part of the main window`)
  for (const f of loadedFrom(path.join(PUBLIC, 'app.js'))) assert.ok(!inside(f, 'studio'), `the main window loads ${name(f)}, a part of Studio`)
})
