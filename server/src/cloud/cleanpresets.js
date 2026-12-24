// SPDX-License-Identifier: AGPL-3.0-only
// Cleanup presets (CLEANUP.md K38): how a scan is cleaned and meshed when
// nobody is choosing each step — Simple's Tidy it up and Make the mesh, a scan
// cleaned unattended from the inbox or the command line, or several dropped
// at once. Four are built in (Draft, Standard, Fine detail, and Measuring, which
// moves no point: CAPTURE.md Y89); your own are
// kept in Settings (cleaning.presets), each with the scanner it is for, and
// the preset last used with a scanner is offered for it again
// (cleaning.lastFor).
//
// A preset says what to do with what the scan check finds (analyse.js
// checkCloud): the base, the loose pieces, the doubled layers and the marker
// dots are taken only where the check found them. It never names places on a
// scan, so one preset fits every scan.

/** A preset's fields and their defaults. */
export const PRESET_FIELDS = {
  name: '',
  /** The scanner it is for: a name as you give it (a calibration's, say); '' for any. */
  scanner: '',
  base: true,
  isolate: true,
  overlap: true,
  markers: true,
  /** How far past a marker dot's edge it is cut out, mm. */
  markerOffset: 0.5,
  /** The dots' places filled with points continued from round them; false: left as holes, nothing made up. */
  fillDots: true,
  /** auto: as the check says (light, medium where the scan is noisy); off; or light, medium, strong. */
  strays: 'auto',
  /** The points smoothed at this strength (0 to 1); 0 for not. */
  smooth: 0,
  /** The points thinned to this distance apart, mm; 0 for not. */
  simplify: 0,
  /** A mesh made after the points. */
  mesh: true,
  method: 'closed',
  quality: 'quick',
  /** Spikes taken off the mesh as made (CLEANUP.md K71). */
  spikes: false,
  /** The mesh made again of even triangles, smaller where it turns (CLEANUP.md K72). */
  even: false,
  /** Holes filled up to this size, mm; null: Settings' size (pipeline.fillHolesUnderMm); 0 for none. */
  fillHolesMm: null,
  /** Mesh Doctor's repair after the mesh is made. */
  repair: true,
  /**
   * A scan whose project kept its frames, fused again from them at this distance, mm, before it is cleaned (CLEANUP.md
   * K78); null: at the scan's own distance; 0: the scan as its program fused it.
   */
  fuseMm: null,
}

const STRAYS = ['auto', 'off', 'light', 'medium', 'strong']
export const MAX_OWN_PRESETS = 30

/** The built-in presets, by id: what Simple offers first. */
export const BUILT_IN = [
  { ...PRESET_FIELDS, id: 'draft', name: 'Draft', strays: 'medium', simplify: 0.4, quality: 'quick' },
  { ...PRESET_FIELDS, id: 'standard', name: 'Standard' },
  { ...PRESET_FIELDS, id: 'fine', name: 'Fine detail', strays: 'light', markerOffset: 0.3, quality: 'fine', fillHolesMm: 3 },
  // For measuring (CAPTURE.md Y89): what is not the part taken away, and nothing else. No point moved, none thinned,
  // nothing filled or made up; no mesh, which would lie between the points. The points as the scanner put them.
  { ...PRESET_FIELDS, id: 'measuring', name: 'Measuring', fillDots: false, smooth: 0, simplify: 0, mesh: false, fillHolesMm: 0, repair: false },
]

const clamp = (v, lo, hi, def) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def
}
const text = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n) : '')

/** A preset as held: each field to its type and range; null where it has no name or the name is a built-in one. */
export function keptPreset(item) {
  if (item === null || typeof item !== 'object' || Array.isArray(item)) return null
  const name = text(item.name, 60)
  if (!name || BUILT_IN.some((b) => b.name.toLowerCase() === name.toLowerCase() || b.id === name.toLowerCase())) return null
  const bool = (k) => (typeof item[k] === 'boolean' ? item[k] : PRESET_FIELDS[k])
  // Under the steps' own least (0.01 mm) a value is none: kept, it made an unattended cleanup fail (K49 C6).
  const fill0 = item.fillHolesMm === null || item.fillHolesMm === undefined || item.fillHolesMm === '' ? null : clamp(item.fillHolesMm, 0, 1000, null)
  const fill = fill0 !== null && fill0 < 0.01 ? 0 : fill0
  const simplify = clamp(item.simplify, 0, 50, 0)
  // Under fusion's least (0.05 mm) a distance is none: the scan as its program fused it.
  const fuse0 = item.fuseMm === null || item.fuseMm === undefined || item.fuseMm === '' ? null : clamp(item.fuseMm, 0, 10, null)
  return {
    name,
    scanner: text(item.scanner, 60),
    base: bool('base'),
    isolate: bool('isolate'),
    overlap: bool('overlap'),
    markers: bool('markers'),
    markerOffset: clamp(item.markerOffset, 0, 3, 0.5),
    fillDots: bool('fillDots'),
    strays: STRAYS.includes(item.strays) ? item.strays : 'auto',
    smooth: clamp(item.smooth, 0, 1, 0),
    simplify: simplify < 0.01 ? 0 : simplify,
    mesh: bool('mesh'),
    method: ['open', 'half'].includes(item.method) ? item.method : 'closed',
    spikes: bool('spikes'),
    even: bool('even'),
    quality: item.quality === 'fine' ? 'fine' : 'quick',
    fillHolesMm: fill,
    repair: bool('repair'),
    fuseMm: fuse0 !== null && fuse0 < 0.05 ? 0 : fuse0,
  }
}

/** Your own presets as held: each kept, the first of a name (case aside), at most MAX_OWN_PRESETS. */
export function keptPresets(list) {
  const seen = new Set()
  const out = []
  for (const item of Array.isArray(list) ? list : []) {
    const p = keptPreset(item)
    if (!p || seen.has(p.name.toLowerCase()) || out.length >= MAX_OWN_PRESETS) continue
    seen.add(p.name.toLowerCase())
    out.push(p)
  }
  return out
}

/** The presets last used with each scanner, as held: [{ scanner, preset }], one a scanner, the last 50. */
export function keptLastFor(list) {
  const by = new Map()
  for (const item of Array.isArray(list) ? list : []) {
    if (item === null || typeof item !== 'object') continue
    const preset = text(item.preset, 60)
    if (!preset) continue
    const scanner = text(item.scanner, 60)
    by.delete(scanner.toLowerCase())
    by.set(scanner.toLowerCase(), { scanner, preset })
  }
  return [...by.values()].slice(-50)
}

/**
 * The preset of a name: a built-in one by its id or name, else one of yours (case aside), else null. The answer is a
 * copy, with id (the built-in's, or 'own').
 */
export function presetNamed(own, name) {
  const n = String(name ?? '').trim().toLowerCase()
  if (!n) return null
  const b = BUILT_IN.find((p) => p.id === n || p.name.toLowerCase() === n)
  if (b) return { ...b }
  const o = (own ?? []).find((p) => p.name.toLowerCase() === n)
  return o ? { ...keptPreset(o), id: 'own' } : null
}

/** The preset offered for a scanner: the one last used with it, else the one last used at all, else Standard. */
export function presetFor(cleaning, scanner = '') {
  const last = cleaning?.lastFor ?? []
  const s = String(scanner ?? '').trim().toLowerCase()
  const mine = last.find((x) => x.scanner.toLowerCase() === s)?.preset
  for (const name of [mine, cleaning?.preset, 'standard']) {
    const p = name && presetNamed(cleaning?.presets, name)
    if (p) return p
  }
  return { ...BUILT_IN[1] }
}

/** lastFor with this scanner's preset set (the latest last). */
export function rememberFor(lastFor, scanner, preset) {
  return keptLastFor([...(lastFor ?? []), { scanner: String(scanner ?? ''), preset: String(preset ?? '') }])
}

/**
 * The cloud's steps for a scan, from what its check found (checkCloud: steps) and a preset: [{ op, params }], in the
 * order played — the base, the loose pieces, the doubled layers, the dots, the stray points, then smoothing and
 * thinning last, on what is left.
 */
export function stepsFor(check, preset) {
  const p = preset ?? BUILT_IN[1]
  const found = new Map((check?.steps ?? []).map((s) => [s.op, s.params ?? {}]))
  const out = []
  // A table apart from the part comes with its plane (analyse.js, K75); a base on its own is found again.
  if (p.base && found.has('base')) out.push({ op: 'base', params: found.get('base') })
  // A clamp against the part, told apart by the scan (analyse.js, K75): with the base, the part's surroundings (K8).
  if (p.base) for (const s of check?.steps ?? []) if (s.op === 'delete' && s.params?.fixture) out.push({ op: 'delete', params: s.params })
  if (p.isolate && found.has('isolate')) out.push({ op: 'isolate', params: found.get('isolate') })
  if (p.overlap && found.has('overlap')) out.push({ op: 'overlap', params: {} })
  if (p.markers && found.has('markers')) out.push({ op: 'markers', params: { ...found.get('markers'), offset: p.markerOffset, ...(p.fillDots === false ? { fill: false } : {}) } })
  if (p.strays !== 'off') out.push({ op: 'strays', params: { strength: p.strays === 'auto' ? (found.get('strays')?.strength ?? 'light') : p.strays } })
  if (p.smooth > 0) out.push({ op: 'smooth', params: { strength: p.smooth } })
  if (p.simplify > 0) out.push({ op: 'simplify', params: { spacing: p.simplify } })
  return out
}

/**
 * The mesh as a preset asks: { settings: { wanted, method, quality }, steps: [{ op, params }] } — Mesh Doctor's repair
 * and the holes under its size filled with tangent patches, as Simple's one click does (CLEANUP.md K23). holeMm:
 * Settings' size, for a preset that leaves it to them.
 */
export function meshFor(preset, holeMm = 8) {
  const p = preset ?? BUILT_IN[1]
  if (!p.mesh) return { settings: { wanted: false }, steps: [] }
  const size = p.fillHolesMm === null || p.fillHolesMm === undefined ? holeMm : p.fillHolesMm
  const steps = []
  if (p.repair) steps.push({ op: 'repair', params: { patch: 'tangent' } })
  if (size > 0) steps.push({ op: 'fillHoles', params: { size, patch: 'tangent' } })
  return { settings: { wanted: true, method: p.method, quality: p.quality, spikes: p.spikes === true, even: p.even === true }, steps }
}

/**
 * A preset read off a cleanup's list as it stands (state: clean.js), for "Keep as a preset": each kind of step the
 * list has, with its numbers. What a preset cannot hold (a selection, a step switched off, a share thinned rather
 * than a distance; a plane, which stands where this one scan lies) is left out and said in `left`, points deleted beyond
 * a plane as 'plane', the mesh cut along one as 'mesh cut' (STUDIO.md W69). fused: the distance the scan was fused again at from its frames, kept
 * as the preset's (K78). Returns { preset, left: [op] }.
 */
export function presetFromState(state, { name, scanner = '', fused = null } = {}) {
  const on = (state?.steps ?? []).filter((s) => s.enabled !== false)
  const of = (op) => on.find((s) => s.op === op)
  const left = [...new Set(on.filter((s) => !['base', 'isolate', 'overlap', 'markers', 'strays', 'smooth', 'simplify'].includes(s.op)).map((s) => (s.op === 'delete' && s.params?.selection?.kind === 'plane' ? 'plane' : s.op)))]
  const strays = of('strays')
  const simplify = of('simplify')
  if (simplify && !(simplify.params?.spacing > 0)) left.push('simplify')
  const mesh = state?.mesh ?? {}
  const msteps = (mesh.steps ?? []).filter((s) => s.enabled !== false)
  const fill = msteps.find((s) => s.op === 'fillHoles' && Number(s.params?.size) > 0)
  left.push(...new Set(msteps.filter((s) => !['repair', 'fillHoles'].includes(s.op)).map((s) => `mesh ${s.op}`)))
  const preset = keptPreset({
    name,
    scanner,
    base: Boolean(of('base')),
    isolate: Boolean(of('isolate')),
    overlap: Boolean(of('overlap')),
    markers: Boolean(of('markers')),
    markerOffset: of('markers')?.params?.offset ?? 0.5,
    fillDots: of('markers')?.params?.fill !== false,
    strays: strays ? (STRAYS.includes(strays.params?.strength) ? strays.params.strength : 'auto') : 'off',
    smooth: of('smooth') ? (of('smooth').params?.strength ?? 0.5) : 0,
    simplify: simplify?.params?.spacing > 0 ? simplify.params.spacing : 0,
    mesh: mesh.wanted === true,
    method: mesh.method,
    quality: mesh.quality,
    spikes: mesh.spikes === true,
    even: mesh.even === true,
    fillHolesMm: fill ? Number(fill.params.size) : 0,
    repair: msteps.some((s) => s.op === 'repair'),
    // A cleanup of a scan fused again from its frames: that distance, kept for the next (K78).
    fuseMm: fused,
  })
  return { preset, left }
}
