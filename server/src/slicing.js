// SPDX-License-Identifier: AGPL-3.0-only
// A finished part sliced by the slicer on this computer (ROADMAP D7): a
// printer takes a sliced job, never the part itself. The slicer is run by its
// command line with the person's own printer, process and filament, read out
// of its settings and written to a scratch folder; the settings themselves are
// never written to, and the slicer keeps its own data in the scratch folder.
//
// OrcaSlicer, Bambu Studio and QIDI Studio (made from it) keep a preset as a JSON file that names the one
// it inherits from; their command line takes whole ones only, so they are put
// together here. PrusaSlicer is asked what it has and takes presets by name.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { jobPictureApart } from './scanwork.js'
import { putPicture, sheetOf, sizesOf } from './thumbnail.js'

/** How each slicer is driven, and where its settings are. */
const KINDS = {
  orca: { how: 'bambu', name: 'OrcaSlicer', folder: 'OrcaSlicer', conf: 'OrcaSlicer.conf', flatpak: 'io.github.softfever.OrcaSlicer' },
  bambu: { how: 'bambu', name: 'Bambu Studio', folder: 'BambuStudio', conf: 'BambuStudio.conf', flatpak: 'com.bambulab.BambuStudio' },
  // Its command line knows no --datadir and stops at one (−2); it writes nothing to its own settings either.
  qidi: { how: 'bambu', name: 'QIDI Studio', folder: 'QIDIStudio', conf: 'QIDIStudio.conf', noData: true },
  prusa: { how: 'prusa', name: 'PrusaSlicer', folder: 'PrusaSlicer', flatpak: 'com.prusa3d.PrusaSlicer' },
}
export const SLICERS = Object.keys(KINDS)
/** A slice, or a question to a slicer, given up after this long. */
const SLICE_MS = 10 * 60_000
const ASK_MS = 60_000
/** The most parts put on one plate. */
export const MOST_PARTS = 50

const bad = (msg, status = 400) => Object.assign(new Error(msg), { status, code: 'slicing' })

/** The slicer's settings folder on this computer, or null. */
export function slicerFolder(id, { platform = process.platform, env = process.env, isDir = (d) => fs.existsSync(d) } = {}) {
  const k = KINDS[id]
  if (!k) return null
  const p = platform === 'win32' ? path.win32 : path.posix
  const tries =
    platform === 'win32'
      ? [env.APPDATA && p.join(env.APPDATA, k.folder)]
      : platform === 'darwin'
        ? [env.HOME && p.join(env.HOME, 'Library', 'Application Support', k.folder)]
        : [env.XDG_CONFIG_HOME && p.join(env.XDG_CONFIG_HOME, k.folder), env.HOME && p.join(env.HOME, '.config', k.folder), env.HOME && k.flatpak && p.join(env.HOME, '.var', 'app', k.flatpak, 'config', k.folder)]
  return tries.filter(Boolean).find(isDir) ?? null
}

function readJson(file) {
  const text = fs.readFileSync(file, 'utf8')
  // Some begin with a byte order mark.
  return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
}

/** A .conf of OrcaSlicer's or Bambu Studio's: JSON, then a line with its checksum. Only what is named here is kept of it: it holds access codes too. */
function readConf(file) {
  try {
    const text = fs.readFileSync(file, 'utf8')
    const c = JSON.parse(text.slice(0, text.lastIndexOf('}') + 1))
    const p = c.presets ?? {}
    // The bed's plate last used with each printer: by name in Bambu Studio, by number in OrcaSlicer.
    const plates = { ...(c.user_bed_type_list && typeof c.user_bed_type_list === 'object' ? c.user_bed_type_list : {}) }
    for (const o of Array.isArray(c.orca_presets) ? c.orca_presets : []) if (typeof o?.machine === 'string' && o.curr_bed_type) plates[o.machine] ??= String(o.curr_bed_type)
    return { plates, machine: p.machine ?? null, process: p.process ?? null, filament: Array.isArray(p.filaments) ? (p.filaments[0] ?? null) : null, models: Array.isArray(c.models) ? c.models : [], user: typeof c.app?.preset_folder === 'string' ? c.app.preset_folder : '' }
  } catch {
    return { plates: {}, machine: null, process: null, filament: null, models: [], user: '' }
  }
}

/** Of a preset, what reaches a printer on the network: never copied into a scratch file. */
const PRIVATE = /^(print_host|printhost_|bbl_use_printhost|printer_agent)/
const TYPES = ['machine', 'process', 'filament']
/** The bed's plates, by the slicers' own numbers, and a filament's bed temperature on each. The command line takes the first where none is said. */
const PLATES = { 1: ['Cool Plate', 'cool_plate_temp'], 2: ['Engineering Plate', 'eng_plate_temp'], 3: ['High Temp Plate', 'hot_plate_temp'], 4: ['Textured PEI Plate', 'textured_plate_temp'], 5: ['Supertack Plate', 'supertack_plate_temp'] }
const PLATE_NAMES = Object.values(PLATES).map(([name]) => name)
/** A plate by its name or number; null where it is neither. */
const plateOf = (v) => (PLATE_NAMES.includes(v) ? v : (PLATES[v]?.[0] ?? null))

/**
 * The presets of OrcaSlicer or Bambu Studio in a settings folder: the makers' of the printers set up there, and the
 * person's own. Each file is read when it is asked for.
 */
export class BambuPresets {
  constructor(folder, conf) {
    this.folder = folder
    this.conf = readConf(path.join(folder, conf))
    this.files = { machine: new Map(), process: new Map(), filament: new Map() }
    this.own = { machine: new Set(), process: new Set(), filament: new Set() }
    this.read = new Map()
    this.whole = new Map()
    // The person's own first: one of the same name is theirs. "Temp" is the slicer's scratch.
    for (const user of [...new Set([this.conf.user, 'default'].filter((u) => u && !/[\\/]|^\.+$/.test(u)))])
      for (const type of TYPES) {
        const dir = path.join(folder, 'user', user, type)
        for (const f of this.#jsonIn(dir)) {
          const j = this.#json(f)
          if (typeof j?.name === 'string' && !this.files[type].has(j.name)) {
            this.files[type].set(j.name, f)
            this.own[type].add(j.name)
          }
        }
      }
    // A maker's list names each preset and its file.
    const vendors = [...new Set([...this.conf.models.map((m) => m?.vendor), 'OrcaFilamentLibrary'])].filter((v) => typeof v === 'string' && v && !/[\\/]|^\.+$/.test(v))
    for (const v of vendors) {
      const list = this.#json(path.join(folder, 'system', `${v}.json`))
      for (const type of TYPES)
        for (const e of list?.[`${type}_list`] ?? []) {
          if (typeof e?.name !== 'string' || typeof e.sub_path !== 'string' || e.sub_path.split(/[\\/]/).includes('..')) continue
          if (!this.files[type].has(e.name)) this.files[type].set(e.name, path.join(folder, 'system', v, e.sub_path))
        }
    }
  }

  #jsonIn(dir) {
    try {
      return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? this.#jsonIn(path.join(dir, e.name)) : e.name.endsWith('.json') ? [path.join(dir, e.name)] : []))
    } catch {
      return []
    }
  }

  #json(file) {
    if (!this.read.has(file)) {
      let j
      try {
        j = readJson(file)
      } catch {
        j = null
      }
      this.read.set(file, j && typeof j === 'object' && !Array.isArray(j) ? j : null)
    }
    return this.read.get(file)
  }

  /** A preset's own file, as it is; null where there is none. */
  bare(type, name) {
    const f = this.files[type].get(name)
    return f ? this.#json(f) : null
  }

  /** A preset with all it inherits; null where a part of it is missing. */
  preset(type, name, seen = []) {
    const key = `${type}|${name}`
    if (this.whole.has(key)) return this.whole.get(key)
    const j = this.bare(type, name)
    if (!j || seen.includes(name)) return null
    let out = {}
    if (j.inherits) {
      const base = this.preset(type, j.inherits, [...seen, name])
      if (!base) return null
      out = { ...base }
    }
    for (const i of Array.isArray(j.include) ? j.include : []) {
      const part = this.preset(type, i, [...seen, name])
      if (part) out = { ...out, ...part }
    }
    for (const [k, v] of Object.entries(j)) if (!PRIVATE.test(k)) out[k] = v
    delete out.include
    this.whole.set(key, out)
    return out
  }

  #usable(type, name) {
    return this.own[type].has(name) || String(this.bare(type, name)?.instantiation) === 'true'
  }

  /** The printers set up in the slicer: [{ name, model, own }], the one last used first. */
  machines() {
    const out = []
    for (const name of this.files.machine.keys()) {
      if (!this.#usable('machine', name)) continue
      const own = this.own.machine.has(name)
      const p = this.preset('machine', name)
      if (!p || p.printer_technology === 'SLA') continue
      const model = p.printer_model ?? ''
      const nozzle = String([p.nozzle_diameter].flat()[0] ?? '')
      // A maker's list has every printer it makes: those set up here, at the nozzles set up.
      const set = this.conf.models.find((m) => m?.model === model)
      if (!own && !(set && (!set.nozzle_diameter || String(set.nozzle_diameter).split(';').includes(nozzle) || nozzle === ''))) continue
      out.push({ name, model, own })
    }
    const last = (m) => (m.name === this.conf.machine ? 0 : 1)
    return out.sort((a, b) => last(a) - last(b) || a.name.localeCompare(b.name))
  }

  /** The processes and filaments for a printer, the ones last used or the printer's own choice first: { process: [names],
   *  filament: [names], plate (the bed's, last used), beds: { filament: { plate: °C } } for the plates it can be printed on }. */
  async forMachine(machine) {
    const m = this.preset('machine', machine)
    if (!m) throw bad(`${machine} is not one of this slicer's printers.`, 404)
    // One of the person's own stands on a maker's: what fits that fits it.
    const names = new Set([machine])
    for (let at = this.bare('machine', machine); at?.inherits && !names.has(at.inherits); at = this.bare('machine', at.inherits)) names.add(at.inherits)
    const out = {}
    for (const type of ['process', 'filament']) {
      const list = []
      let n = 0
      for (const name of this.files[type].keys()) {
        // A maker's presets are thousands of files: the service answers others between them.
        if (++n % 50 === 0) await new Promise((r) => setImmediate(r))
        if (!this.#usable(type, name)) continue
        const p = this.preset(type, name)
        const fits = Array.isArray(p?.compatible_printers) ? p.compatible_printers : []
        if (fits.length ? fits.some((x) => names.has(x)) : this.own[type].has(name) && p) list.push(name)
      }
      const first = [this.conf.machine === machine ? this.conf[type] : null, [m[type === 'process' ? 'default_print_profile' : 'default_filament_profile']].flat()[0]].filter((x) => x && list.includes(x))
      const rank = (n) => (first.includes(n) ? first.indexOf(n) : first.length + (this.own[type].has(n) ? 0 : 1))
      out[type] = list.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    }
    // Smooth PEI where nothing says, as the slicer's own window has it.
    out.plate = plateOf(this.conf.plates[machine]) ?? [...names].map((n) => plateOf(this.conf.plates[n])).find(Boolean) ?? plateOf(m.default_bed_type) ?? PLATES[3][0]
    out.beds = Object.fromEntries(
      out.filament.map((name) => {
        const f = this.preset('filament', name)
        return [name, Object.fromEntries(Object.values(PLATES).flatMap(([plate, key]) => (Number([f[key]].flat()[0]) > 0 ? [[plate, Number([f[key]].flat()[0])]] : [])))]
      }),
    )
    return out
  }

  /** A preset whole, as the command line takes one, written to a file. */
  write(type, name, machine, file) {
    const p = this.preset(type, name)
    if (!p) throw bad(`The slicer's settings have no ${type} "${name}", or a part of it is missing.`, 404)
    const out = { ...p, type, name, from: 'system' }
    for (const k of ['inherits', 'instantiation', 'compatible_printers_condition', 'compatible_prints_condition', 'compatible_prints', 'setting_id', 'filament_id']) if (type !== 'filament' || k !== 'filament_id') delete out[k]
    if (type !== 'machine') out.compatible_printers = [machine]
    fs.writeFileSync(file, JSON.stringify(out))
  }
}

/** PrusaSlicer's program for the command line: on Windows the one that writes to a console, beside the window's. */
function prusaExe(exe, isFile = (f) => fs.existsSync(f)) {
  const cli = exe.replace(/prusa-slicer\.exe$/i, 'prusa-slicer-console.exe')
  return cli !== exe && isFile(cli) ? cli : exe
}

/** A program run to its end: { code, text } of what it said, at most the last 64 KB; stopped past ms or by the signal. */
export function run(exe, args, { ms, signal, cwd } = {}) {
  return new Promise((resolve, reject) => {
    let text = ''
    const child = spawn(exe, args, { windowsHide: true, cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    const take = (d) => (text = (text + d).slice(-65536))
    child.stdout.on('data', take)
    child.stderr.on('data', take)
    let why = null
    const stop = (w) => {
      why = w
      child.kill('SIGKILL')
    }
    const timer = setTimeout(() => stop(bad(`The slicer was still at it after ${Math.round(ms / 60000)} min and was stopped.`, 422)), ms)
    const onAbort = () => stop(Object.assign(new Error('Cancelled'), { code: 'cancelled' }))
    signal?.addEventListener('abort', onAbort, { once: true })
    if (signal?.aborted) onAbort()
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    child.on('error', (err) => {
      done()
      reject(bad(`The slicer would not start: ${err.message}`, 422))
    })
    child.on('close', (code) => {
      done()
      if (why) reject(why)
      else resolve({ code, text })
    })
  })
}

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 's2c-slice-'))
/** A question to PrusaSlicer, answered as JSON in a file. */
async function askPrusa(exe, args, { folder, runner = run }) {
  const dir = scratch()
  try {
    const out = path.join(dir, 'answer.json')
    const r = await runner(prusaExe(exe), [...(folder ? ['--datadir', folder] : []), ...args, '--output', out], { ms: ASK_MS, cwd: dir })
    if (!fs.existsSync(out)) throw bad(`PrusaSlicer did not say what it has set up: ${lastLine(r.text) || 'it answered nothing'}`, 422)
    return readJson(out)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
const lastLine = (text) => text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).at(-1) ?? ''

/** The picture's sizes where a printer's preset names none. */
const SIZES = [
  [300, 300],
  [96, 96],
]

/** A slicer's answers kept this long. */
const KEEP_MS = 5 * 60_000

/** The slicers of this computer ([{ id, name, exe }] from desktop/slicers.cjs) as this app can drive them. */
export class Slicing {
  constructor({ slicers = [], folderOf = slicerFolder, runner = run, drawn = jobPictureApart } = {}) {
    this.slicers = slicers.filter((s) => KINDS[s.id])
    this.folderOf = folderOf
    this.runner = runner
    this.drawn = drawn
    this.kept = new Map()
  }

  list() {
    return this.slicers.map(({ id, name }) => ({ id, name }))
  }

  #slicer(id) {
    const s = this.slicers.find((x) => x.id === id)
    if (!s) throw bad(`${KINDS[id]?.name ?? 'That slicer'} is not on this computer.`, 404)
    const folder = this.folderOf(id)
    if (!folder) throw bad(`${s.name} has no settings here yet: open it once and set your printer up.`, 409)
    return { ...s, how: KINDS[id].how, folder }
  }

  async #keep(key, make) {
    const k = this.kept.get(key)
    if (k && Date.now() - k.at < KEEP_MS) return k.value
    const value = await make()
    this.kept.set(key, { at: Date.now(), value })
    return value
  }

  #presets(s) {
    return this.#keep(`presets|${s.id}`, () => new BambuPresets(s.folder, KINDS[s.id].conf))
  }

  #prusaPrinters(s) {
    return this.#keep(`printers|${s.id}`, async () => {
      const a = await askPrusa(s.exe, ['--query-printer-models'], { folder: s.folder, runner: this.runner })
      const out = []
      for (const m of a.printer_models ?? []) for (const v of m.variants ?? []) for (const p of [...(v.printer_profiles ?? []), ...(v.user_printer_profiles ?? [])]) out.push({ name: p.name, model: m.name, bed: p.bed ?? null })
      return out
    })
  }

  /** The printers set up in a slicer: [{ name }]; none is said by an error that says what to do. */
  async machines(id) {
    const s = this.#slicer(id)
    const list = s.how === 'bambu' ? (await this.#presets(s)).machines() : await this.#prusaPrinters(s)
    if (!list.length) throw bad(`${s.name} has no printer set up: open it once and choose yours.`, 409)
    return list.map(({ name, model }) => ({ name, model }))
  }

  /** The processes and filaments for one of a slicer's printers: { process: [names], filament: [names] }, the likeliest first; and the bed's plates (forMachine), where the slicer has them. */
  async profiles(id, machine) {
    const s = this.#slicer(id)
    if (s.how === 'bambu') return (await this.#presets(s)).forMachine(machine)
    const a = await this.#keep(`profiles|${id}|${machine}`, () => askPrusa(s.exe, ['--printer-profile', String(machine), '--query-print-filament-profiles'], { folder: s.folder, runner: this.runner }))
    const all = [...(a.print_profiles ?? []), ...(a.user_print_profiles ?? [])]
    const filament = new Set(all.flatMap((p) => [...(p.filament_profiles ?? []), ...(p.user_filament_profiles ?? [])]))
    return { process: all.map((p) => p.name), filament: [...filament] }
  }

  /**
   * A part sliced: input (3MF or STL) with a slicer's printer, process and filament, into dir. orient: turned onto its
   * best face first, where the slicer does that. others: more parts' files for the same plate, one named twice being two of it.
   * → { files: { gcode, project?, picture? }, minutes, grams, layers, height, warnings, supports (whether it prints any; null where it was not drawn) }.
   */
  async slice({ slicer, machine, process: proc, filament, plate = '', input, others = [], dir, orient = false, signal, picture = sheetOf(path.dirname(input)) }) {
    const s = this.#slicer(slicer)
    const { process: processes, filament: filaments, beds } = await this.profiles(slicer, machine)
    if (!processes.includes(proc)) throw bad(`"${proc}" is not a process of ${machine} in ${s.name}.`)
    if (!filaments.includes(filament)) throw bad(`"${filament}" is not a filament of ${machine} in ${s.name}.`)
    // The plate sets the bed's temperature: said always, as the command line would take a Cool Plate's.
    const bed = beds ? beds[filament]?.[plate] : null
    if (beds && !bed) throw bad(plate ? `${filament} is not for a ${plate}: choose another plate or filament.` : 'Choose the plate on the printer’s bed.')
    fs.rmSync(dir, { recursive: true, force: true })
    fs.mkdirSync(dir, { recursive: true })
    const work = scratch()
    try {
      const from = [input, ...others].map((f, i) => {
        const to = path.join(work, `part${i ? `_${i + 1}` : ''}${path.extname(f).toLowerCase()}`)
        fs.copyFileSync(f, to)
        return to
      })
      const several = from.length > 1
      let warnings = []
      let lies = null // the printer's bed, as its slicer tells it
      let sizes = []
      const files = {}
      if (s.how === 'bambu') {
        const presets = await this.#presets(s)
        const own = presets.preset('machine', machine)
        lies = own?.printable_area ?? null
        sizes = sizesOf(own?.thumbnails, own?.thumbnails_format)
        const f = Object.fromEntries(TYPES.map((t) => [t, path.join(work, `${t}.json`)]))
        presets.write('machine', machine, machine, f.machine)
        presets.write('process', proc, machine, f.process)
        presets.write('filament', filament, machine, f.filament)
        const data = path.join(work, 'data')
        const out = path.join(work, 'out')
        fs.mkdirSync(data)
        fs.mkdirSync(out)
        const r = await this.runner(
          s.exe,
          [...(KINDS[s.id].noData ? [] : ['--datadir', data]), '--debug', '2', '--slice', '0', '--arrange', '1', '--orient', orient ? '1' : '0', '--curr-bed-type', plate, '--load-settings', `${f.machine};${f.process}`, '--load-filaments', f.filament, '--outputdir', out, '--export-3mf', 'sliced.gcode.3mf', ...from],
          { ms: SLICE_MS, signal, cwd: work },
        )
        let said
        try {
          said = readJson(path.join(out, 'result.json'))
        } catch {
          said = null
        }
        const gcode = path.join(out, 'plate_1.gcode')
        if (r.code !== 0 || (said?.return_code ?? 0) !== 0 || !fs.existsSync(gcode)) throw bad(refusal(s.name, said?.error_string, r.text, several), 422)
        if (fs.existsSync(path.join(out, 'plate_2.gcode'))) throw bad(several ? `${from.length} parts do not fit on one plate of this printer: print fewer at a time.` : `${s.name} put the part on more than one plate: open it in ${s.name} and slice it there.`, 422)
        warnings = (said?.sliced_plates ?? []).map((p) => p.warning_message).filter((w) => typeof w === 'string' && w)
        files.gcode = move(gcode, path.join(dir, 'part.gcode'))
        const project = path.join(out, 'sliced.gcode.3mf')
        if (fs.existsSync(project)) files.project = move(project, path.join(dir, 'part.gcode.3mf'))
      } else {
        lies = (await this.#prusaPrinters(s)).find((p) => p.name === machine)?.bed
        const gcode = path.join(work, 'part.gcode')
        // Merged alone, or put about a middle, several would all lie in one place: --duplicate has them laid out on the bed.
        const place = several ? ['--merge', '--duplicate', '1'] : bedCenter(lies) ? ['--center', bedCenter(lies)] : []
        const r = await this.runner(
          prusaExe(s.exe),
          ['--datadir', s.folder, '--printer-profile', machine, '--print-profile', proc, '--material-profile', filament, ...place, '--no-binary-gcode', '--export-gcode', '--output', gcode, ...from],
          { ms: SLICE_MS, signal, cwd: work },
        )
        if (!fs.existsSync(gcode)) throw bad(refusal(s.name, null, r.text, several), 422)
        if (several && /path conflicts found/i.test(r.text)) throw bad(`${s.name} laid the parts over each other: put them on the plate in ${s.name} itself.`, 422)
        warnings = r.text.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^(print )?warning|supports needed:|stability/i.test(l)).slice(0, 5)
        files.gcode = move(gcode, path.join(dir, 'part.gcode'))
      }
      // What it says of itself is read first: a picture before it would be read past. A picture that cannot be put in is none.
      const says = readGcode(files.gcode)
      const pictures = await putPicture(files.gcode, picture, sizes.length ? sizes : SIZES).catch(() => [])
      // The job as it will be printed, to look at before it is sent. None is no fault of the job's.
      const drawn = await this.drawn(files.gcode, path.join(dir, 'job.png'), lies, { signal }).catch(() => null)
      if (drawn) files.picture = path.join(dir, 'job.png')
      return { files, ...says, bed, warnings, pictures, supports: drawn ? drawn.supports : null }
    } finally {
      fs.rmSync(work, { recursive: true, force: true, maxRetries: 3 })
    }
  }
}

/** A file moved, across drives too. */
function move(from, to) {
  fs.copyFileSync(from, to)
  fs.rmSync(from, { force: true })
  return to
}

/** The middle of a bed PrusaSlicer tells of, "x,y"; null where it is not told. */
export function bedCenter(bed) {
  if (!bed) return null
  const o = String(bed.origin ?? '').match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [0, 0]
  // A round bed lies about its origin.
  if (Number.isFinite(bed.diameter) || /circle/i.test(bed.type ?? '')) return '0,0'
  if (!(bed.width > 0 && bed.height > 0)) return null
  return `${bed.width / 2 - (o[0] ?? 0)},${bed.height / 2 - (o[1] ?? 0)}`
}

/** Why a slicer made nothing, in words: its own where it has some. */
function refusal(name, error, text, several = false) {
  const said = [error, ...text.split(/\r?\n/).reverse()].map((l) => String(l ?? '').replace(/^.*?(found error|run:|\[error\])[:,\s]*/i, '').trim()).find((l) => l && !/^success/i.test(l) && !/^(exit|Slic3r::)/i.test(l))
  if (/outside of the print volume|no object is fully inside|not in.*plate|out of.*plate/i.test(`${error ?? ''} ${text}`)) return several ? `${name}: the parts do not all fit this printer's bed as they lie. Print fewer at a time.` : `${name}: the part does not fit this printer's bed as it lies.`
  return said ? `${name} could not slice the part: ${said.slice(0, 300)}` : `${name} could not slice the part, and did not say why. Open the part in it to see.`
}

/** "1d 2h 3m 4s" in minutes. */
function minutesOf(text) {
  const at = (u) => Number(text.match(new RegExp(`(\\d+)\\s*${u}`))?.[1] ?? 0)
  const m = at('d') * 1440 + at('h') * 60 + at('m') + at('s') / 60
  return m > 0 ? Math.round(m * 10) / 10 : null
}

/** What a sliced job says of itself: { minutes, grams, layers, height }, each null where it does not say. */
export function readGcode(file) {
  const fd = fs.openSync(file, 'r')
  let text
  try {
    const { size } = fs.fstatSync(fd)
    const part = (at, n) => {
      const b = Buffer.alloc(Math.max(0, Math.min(n, size - at)))
      fs.readSync(fd, b, 0, b.length, at)
      return b.toString('latin1')
    }
    text = size > 600_000 ? `${part(0, 100_000)}\n${part(size - 500_000, 500_000)}` : part(0, size)
  } finally {
    fs.closeSync(fd)
  }
  const time = text.match(/^; .*?total estimated time: (.+)$/m)?.[1] ?? text.match(/^; estimated printing time \(normal mode\) = (.+)$/m)?.[1]
  const grams = text.match(/^; total filament weight \[g\]\s*:\s*([\d.,\s]+)$/m)?.[1] ?? text.match(/^; total filament used \[g\]\s*=\s*([\d.]+)/m)?.[1] ?? text.match(/^; filament used \[g\]\s*=\s*([\d.,\s]+)$/m)?.[1]
  const sum = grams ? grams.split(',').map(Number).filter(Number.isFinite).reduce((a, b) => a + b, 0) : null
  const layers = text.match(/^; total layers? (?:number|count)\s*[:=]\s*(\d+)/m)?.[1] ?? null
  const height = text.match(/^; max_z_height: ([\d.]+)/m)?.[1] ?? null
  return {
    minutes: time ? minutesOf(time) : null,
    grams: sum ? Math.round(sum * 10) / 10 : null,
    layers: layers ? Number(layers) : countLayers(file),
    height: height ? Number(height) : null,
  }
}

/** PrusaSlicer marks each layer and counts none; one past 64 MB is not counted. */
function countLayers(file) {
  if (fs.statSync(file).size > 64 * 1024 ** 2) return null
  return fs.readFileSync(file, 'latin1').match(/^;LAYER_CHANGE/gm)?.length ?? null
}

/** A sliced job's id: which one a later "send" means. */
export const sliceId = () => randomUUID().slice(0, 8)
