// SPDX-License-Identifier: AGPL-3.0-only
// What the engine's tools do with files, for the model's guard (agent.js, PLAN SEC-3 and SEC-4).
//
// Which inputs name a file, and which tools open or replace the session, is
// read from the tools' own schemas, so a newer engine's are covered as they
// come. The lists by hand are the floor under that: they hold whatever a
// schema says. REVIEWED is every tool of the pinned engine as someone looked
// at it; reviewTools names what a newer engine has that nobody has
// (engine.test.js, run with the engine built).
//
// A path is handed to the engine absolute, as it was checked: the engine
// takes a relative one from the folder a scan or project was last opened from
// or saved into (its server.relativeTo), which may be another part's.

import path from 'node:path'

/** Tools kept from the model whatever their schema says: they open, replace or clear what the pipeline has open. */
export const BLOCKED_TOOLS = new Set(['scan_open', 'session_reset', 'project_load', 'bananascan_open', 'deviation_open_reference', 'flat_open_image', 'mesh_merge_open'])

/** Tools that read a file into the part being made, in place of opening another: the model may use them, on the job's own files. */
export const READS_INTO_PART = new Set(['reverse_import_step'])

/** Inputs that name a file or folder whatever a schema says (tools.js: path, saveTo; bananascan_batch: file; $file anywhere). */
const PATH_FLOOR = new Set(['path', 'saveTo', 'file', '$file'])
/** What nameHider puts real names back into: those, and bananascan_batch's `to` (elsewhere an element's name, or a number). */
export const PATH_KEYS = new Set([...PATH_FLOOR, 'to'])

const NAMED_PATH = /^(paths?|files?|filename|folders?|dir|directory|saveTo|output|out|.+(Path|File|Filename|Folder|Dir|Directory)|.+_(path|file|folder|dir))$/
const SAID_PATH = /relative path|absolute path|file path|on this computer|\bfolder (?:to|the file)|\bfile to (?:read|write|open|save)|a \.\w+ file its|JSON file of/i

const variants = (s, depth = 0) => (s && typeof s === 'object' && depth < 8 ? [s, ...[...(s.anyOf ?? []), ...(s.oneOf ?? []), ...(s.allOf ?? [])].flatMap((x) => variants(x, depth + 1))] : [])
const itemsOf = (schemas) => schemas.flatMap((s) => variants(Array.isArray(s.items) ? { anyOf: s.items } : s.items))
const propOf = (schemas, key) => schemas.flatMap((s) => (s.properties && Object.hasOwn(s.properties, key) ? variants(s.properties[key]) : []))
const takesText = (schemas) => schemas.some((s) => (s.type === 'string' || (Array.isArray(s.type) && s.type.includes('string'))) && !s.enum && s.const === undefined && s.format !== 'binary')
/** Whether an input is text, or a list of it. */
const textual = (schemas) => takesText(schemas) || takesText(itemsOf(schemas))

/** Whether the input `key`, by its schema, names a file or folder: by its name at a call's top level, by its description anywhere. */
function namesFile(key, schemas, depth) {
  if (!textual(schemas)) return false
  return (depth === 0 && NAMED_PATH.test(key)) || schemas.some((s) => SAID_PATH.test(s.description ?? ''))
}

/** Every [dotted input, schemas, depth] of a tool's schema. */
function inputsOf(schemas, prefix = '', depth = 0, out = []) {
  if (depth > 8) return out
  for (const key of new Set(schemas.flatMap((s) => Object.keys(s.properties ?? {})))) {
    const of = propOf(schemas, key)
    out.push([prefix + key, of, depth])
    inputsOf([...of, ...itemsOf(of)], `${prefix}${key}.`, depth + 1, out)
  }
  return out
}

/** The inputs of a tool that name a file or folder, by its schema: "path", "calls.to". */
export function pathInputs(tool) {
  return inputsOf(variants(tool?.inputSchema))
    .filter(([name, schemas, depth]) => namesFile(name.split('.').at(-1), schemas, depth))
    .map(([name]) => name)
    .sort()
}

/** The names of all the inputs that name files, the tools' own and the floor's. tools: the engine's, by name. */
export function pathKeys(tools) {
  return new Set([...PATH_KEYS, ...[...(tools?.values?.() ?? [])].flatMap((t) => pathInputs(t).map((n) => n.split('.').at(-1)))])
}

/**
 * Whether a tool opens or replaces the session, so is kept from the model: on the floor, or by its schema. The
 * engine's tools that replace the session take `discard`; those that open a file require its path, "the file to read".
 */
export function opensSession(name, tool) {
  if (BLOCKED_TOOLS.has(name)) return true
  if (READS_INTO_PART.has(name)) return false
  const schemas = variants(tool?.inputSchema)
  if (propOf(schemas, 'discard').length) return true
  return schemas.some((s) => (s.required ?? []).some((k) => propOf(schemas, k).some((p) => /\bfile to (read|open)/i.test(p.description ?? ''))))
}

/**
 * A path the model gave, absolute, as the engine is handed it: a relative one taken from the job's input/. Null when
 * it is not inside input/. The rest of the job's folder is the app's: job.json, the checkpoint, the transcript of what
 * was sent, the run's files and out/, which goes to the person; an export tool's path could replace them
 * (AUDIT-2026-11-30 S12). input/ holds the scan, the model's answers cut short, and what it saves.
 */
export function jobPath(value, jobDir) {
  if (typeof value !== 'string' || !value || value.includes('\0')) return null
  // Up and out: "..", and what Windows may read as it ("...", ".. ").
  if (value.split(/[\\/]/).some((s) => /^\.[. ]+$/.test(s))) return null
  // A colon past the drive's is a hidden stream, or a folder of another drive (C:x).
  if (process.platform === 'win32' && value.replace(/^[a-z]:(?=[\\/])/i, '').includes(':')) return null
  const root = path.resolve(jobDir, 'input')
  const abs = path.isAbsolute(value) ? path.resolve(value) : path.resolve(root, value)
  const rel = path.relative(root, abs)
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return null
  // A folder said to be one stays so: the engine names the file in it.
  return /[\\/]$/.test(value) && !abs.endsWith(path.sep) ? abs + path.sep : abs
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * The model's call as it may go to the engine: { args } with each file in it absolute and in the job's folder, or
 * { refused } with why not. tool: its definition, as the engine lists it, when it does.
 */
export function confineCall(name, args, jobDir, tool) {
  if (typeof name !== 'string') return { refused: 'Name the tool as text: { "tool": "scan_qa", "arguments": { … } }.' }
  if (opensSession(name, tool)) return { refused: `${name} is reserved for the pipeline: the scan is already open. Work on it as it is.` }
  // A batch goes through banana_batch, where each of its calls is checked: never straight to the engine's, nor one inside another.
  if (name === 'bananascan_batch') return { refused: 'Run several tools with banana_batch { calls: [{ tool, arguments }] }, not bananascan_batch.' }
  if (!isObject(args)) return { refused: `Give ${name}'s arguments as an object, {} for none.` }
  // The engine puts a file's JSON in a $file's place: a whole call read from one would bring paths nobody checked.
  if (Object.hasOwn(args, '$file')) return { refused: 'Give the arguments themselves, not a $file of them all; a $file inside them is taken.' }
  const refuse = (key, value) => ({ refused: `Read and write files only inside the job's input folder (${path.join(jobDir, 'input')}), or by a path relative to it: ${key} "${value}" is outside it, or climbs out with "..".` })
  let refused = null
  const walk = (value, schemas, depth) => {
    if (refused || value === null || typeof value !== 'object') return value
    // What lies deeper than this is not looked into, so does not go.
    if (depth > 32) {
      refused = { refused: 'The arguments are nested too deep.' }
      return value
    }
    if (Array.isArray(value)) {
      const of = itemsOf(schemas)
      return value.map((v) => walk(v, of, depth + 1))
    }
    const out = {}
    for (const [key, v] of Object.entries(value)) {
      // Copied by the engine, it would become the object's own prototype, a path in it read as the call's.
      if (key === '__proto__') {
        refused = { refused: '"__proto__" is no argument of any tool.' }
        return value
      }
      const of = propOf(schemas, key)
      // Of the floor unless its schema takes no text there (reverse_plane_along_path's path is a curve).
      const floored = depth === 0 && PATH_FLOOR.has(key) && (!of.length || textual(of) || typeof v === 'string')
      if (key === '$file' || floored || namesFile(key, of, depth)) {
        // Empty at the top: as if not given.
        if (depth === 0 && (v === null || v === undefined || v === '')) continue
        const list = Array.isArray(v) && !takesText(of) && takesText(itemsOf(of))
        const given = list ? v : [v]
        const found = given.map((p) => jobPath(p, jobDir))
        const bad = found.indexOf(null)
        if (bad >= 0) {
          refused = typeof given[bad] === 'string' ? refuse(key, given[bad]) : { refused: `Give ${key} as text: the file's path.` }
          return value
        }
        out[key] = list ? found : found[0]
        continue
      }
      // Named as a path but not known as one (a sweep's path may be a sketch's name): left as it is, unless it leads out.
      if (typeof v === 'string' && PATH_KEYS.has(key) && !of.length && (path.isAbsolute(v) || /(^|[\\/])\.\.([\\/]|$)/.test(v)) && jobPath(v, jobDir) === null) {
        refused = refuse(key, v)
        return value
      }
      out[key] = walk(v, of, depth + 1)
      if (refused) return value
    }
    return out
  }
  const schemas = variants(tool?.inputSchema)
  const out = walk(args, schemas, 0)
  if (refused) return refused
  // A file to read and none given: the engine would take the whole folder it is in for it.
  const missing = schemas.flatMap((s) => s.required ?? []).find((k) => !Object.hasOwn(out, k) && namesFile(k, propOf(schemas, k), 0))
  if (missing) return { refused: `${name} needs ${missing}: a file in the job's input folder.` }
  return { args: out }
}

/**
 * The tools of the pinned engine (engine.json), each looked at: those that open or replace the session, read files,
 * write them, with the inputs that name those; and those that take none. When the pin moves, reviewTools says what is new.
 */
export const REVIEWED = {
  opens: {
    bananascan_open: [],
    deviation_open_reference: ['path'],
    flat_open_image: ['path'],
    mesh_merge_open: ['path'],
    project_load: ['path', 'saveTo'],
    scan_open: ['path', 'saveTo'],
    session_reset: ['saveTo'],
  },
  reads: {
    bananascan_batch: ['calls.to', 'file'], // writes too (to): never called by the model, banana_batch makes its call
    bananascan_files: ['path'],
    bananascan_read: ['path'],
    reverse_import_step: ['path'],
  },
  writes: {
    bananascan_write: ['path'],
    deviation_export: ['path'],
    deviation_pre_deform: ['path'],
    export_cloud: ['path'],
    export_csv: ['path'],
    export_dxf: ['path'],
    export_step: ['path'],
    export_stl: ['path'],
    export_svg: ['path'],
    flat_render: ['path'],
    mesh_export: ['path'],
    mesh_export_pattern: ['path'],
    project_save: ['path'],
    reverse_body_compare: ['path'],
    reverse_body_review: ['path'],
    reverse_export_step: ['path'],
    reverse_export_stl: ['path'],
    scan_heightmap: ['path'],
    section_render: ['path'],
    stl2cad_export_step: ['path'],
    texture_export_stl: ['path'],
    view_render: ['path'],
  },
  none: [
    'align_auto', 'align_clear', 'align_datum', 'align_frame', 'align_references', 'align_symmetry', 'align_system_add', 'align_system_remove', 'bananascan_status', 'bananascan_wait', 'deviation_align', 'deviation_hotspots',
    'deviation_measure', 'deviation_remove_beside', 'deviation_set_target', 'deviation_settings', 'deviation_volume', 'dimension_add', 'dimension_caliper', 'dimension_remove', 'dimension_set_basic',
    'dimension_set_limit', 'dimension_set_position', 'element_construct', 'element_evidence', 'element_fit', 'element_fit_marked', 'element_remove', 'element_rename', 'element_set_visible',
    'element_unlink', 'flat_calibrate', 'flat_curvature', 'flat_detect_edges', 'flat_dimension_add', 'flat_edges', 'flat_edit', 'flat_fit',
    'flat_note_add', 'flat_objects', 'flat_profile', 'flat_remove', 'flat_report', 'flat_set_alignment', 'guide_read', 'history_checkpoint',
    'history_redo', 'history_restore', 'history_undo', 'mesh_apply_reduced', 'mesh_apply_wrap', 'mesh_boolean', 'mesh_bridge_hole', 'mesh_cut',
    'mesh_cut_preview', 'mesh_defeature', 'mesh_delete_marked', 'mesh_densify', 'mesh_discard_edited', 'mesh_doctor', 'mesh_edit_rim', 'mesh_fill_holes', 'mesh_fill_holes_preview',
    'mesh_find_bores', 'mesh_find_patterns', 'mesh_flatten', 'mesh_flip_normals', 'mesh_inspect', 'mesh_magic_extend', 'mesh_mark', 'mesh_merge', 'mesh_merge_clear',
    'mesh_merge_place', 'mesh_mirror', 'mesh_offset', 'mesh_parts', 'mesh_pattern_points', 'mesh_reduce', 'mesh_remesh', 'mesh_remove_islands', 'mesh_repair', 'mesh_resize_bore',
    'mesh_sharpen', 'mesh_shell', 'mesh_show', 'mesh_smart_scale', 'mesh_smooth', 'mesh_split', 'mesh_stretch', 'mesh_trim', 'mesh_unroll', 'mesh_use_edited', 'mesh_wrap',
    'project_rename', 'report_get', 'reverse_body_check', 'reverse_body_clearance', 'reverse_body_compare_in_deviation', 'reverse_body_describe',
    'reverse_body_fillet_read', 'reverse_body_fillet_try', 'reverse_body_probe', 'reverse_body_section', 'reverse_body_set',
    'reverse_body_volume_compare', 'reverse_build', 'reverse_build_stop', 'reverse_feature_add', 'reverse_feature_clear', 'reverse_feature_list',
    'reverse_feature_move', 'reverse_feature_refit', 'reverse_feature_remove', 'reverse_feature_rollback', 'reverse_feature_schema',
    'reverse_feature_suppress', 'reverse_feature_update', 'reverse_freeform_body', 'reverse_network_auto', 'reverse_network_create',
    'reverse_network_edit', 'reverse_network_read', 'reverse_network_suggest_creases', 'reverse_note_add', 'reverse_note_list', 'reverse_note_resolve',
    'reverse_parameter_add', 'reverse_parameter_list', 'reverse_parameter_remove', 'reverse_parameter_rename', 'reverse_parameter_set',
    'reverse_plan_replace', 'reverse_plan_set', 'reverse_plan_tick', 'reverse_plan_update', 'reverse_plane_along_path', 'reverse_plane_describe',
    'reverse_scan_tube_trace', 'reverse_section_fit', 'reverse_section_outline', 'reverse_section_stack', 'reverse_sketch_candidates',
    'reverse_sketch_edit', 'reverse_sketch_wrap_read', 'reverse_thread_read', 'scan_curvature', 'scan_draft', 'scan_fit_surface', 'scan_gear',
    'scan_nearest', 'scan_outline', 'scan_pattern', 'scan_qa', 'scan_query', 'scan_scale', 'scan_segment', 'section_cut', 'section_get',
    'session_recent', 'session_state', 'thickness_measure', 'thickness_settings', 'view_set', 'workspace_set',
    // The workspaces in beta, there only once switched on in the engine page's own settings, with their two files above.
    // texture_delete is for good, but of a texture in that page's library: no file, and nothing of the part.
    'stl2cad_absorb_loose', 'stl2cad_add_to_face', 'stl2cad_build_solid', 'stl2cad_close_openings', 'stl2cad_deviation',
    'stl2cad_faces', 'stl2cad_find_faces', 'stl2cad_make_face', 'stl2cad_stop',
    'stl2cad_remove_from_face', 'texture_capture_keep', 'texture_capture_lift', 'texture_capture_tile', 'texture_delete', 'texture_fill',
    'texture_layer_add', 'texture_layer_lay', 'texture_layer_move', 'texture_layer_place', 'texture_layer_remove', 'texture_layer_set',
    'texture_layers', 'texture_library', 'texture_make_starter', 'texture_part', 'texture_rename', 'texture_smart_apply', 'texture_smart_find',
    'texture_smart_keep_clear',
  ],
}

/** Inputs that speak of files in words and are none: a label, a file's text, a feature's. */
export const NOT_PATHS = new Set([
  'bananascan_write text',
  'deviation_open_reference name',
  'flat_open_image name',
  'mesh_merge_open name',
  'project_load name',
  // A coordinate system's name, the scanner's among them: "the frame the scan was delivered in".
  'reverse_export_step system',
  'reverse_feature_schema field',
  'reverse_import_step name',
  'scan_open name',
])

/** What the engine lists that nobody has looked at: a sentence each; none when all is as reviewed. */
export function reviewTools(tools) {
  const known = new Map([...['opens', 'reads', 'writes'].flatMap((k) => Object.entries(REVIEWED[k]).map(([n, p]) => [n, { kind: k, paths: p }])), ...REVIEWED.none.map((n) => [n, { kind: 'none', paths: [] }])])
  const out = []
  for (const tool of tools) {
    const was = known.get(tool.name)
    const inputs = inputsOf(variants(tool.inputSchema))
    if (!was) out.push(`${tool.name} is new: it takes ${inputs.map(([n]) => n).join(', ') || 'nothing'}`)
    const paths = new Set(pathInputs(tool))
    for (const p of paths) if (was && !was.paths.includes(p)) out.push(`${tool.name} takes a file by ${p}, new to its review`)
    for (const p of was?.paths ?? []) if (!paths.has(p)) out.push(`${tool.name}'s ${p} names a file, and the guard no longer sees it in its schema`)
    for (const [name, schemas] of inputs) {
      const spoken = textual(schemas) && (/path|file|folder|dir$|directory|url|uri/i.test(name.split('.').at(-1)) || schemas.some((s) => /\bfiles?\b|\bfolders?\b|\bpaths?\b|\bdisk\b/i.test(s.description ?? '')))
      if (spoken && !paths.has(name) && !NOT_PATHS.has(`${tool.name} ${name}`)) out.push(`${tool.name}'s ${name} speaks of a file: say in enginetools.js whether it names one`)
    }
    if (was && (was.kind === 'opens') !== opensSession(tool.name, tool)) out.push(`${tool.name} ${was.kind === 'opens' ? 'is reviewed as opening the session, and the guard lets it through' : `opens or replaces the session by its schema, and is reviewed as ${was.kind}`}`)
  }
  return out
}
