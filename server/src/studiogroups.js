// SPDX-License-Identifier: AGPL-3.0-only
// What Studio's History keeps beside the engine's (PARITY.md X32): the groups
// its features stand in, which the engine has for bodies alone, and the
// changes held back and then built once.

import fs from 'node:fs'
import path from 'node:path'
import { writeFileAtomic } from './atomic.js'

export const GROUPS_FILE = 'studio-groups.json'
const MOST = 200
const bad = (message) => Object.assign(new Error(message), { code: 'bad' })

/** The groups: [{ id, name, features: [ids], folded }]. */
export function readGroups(dir) {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(dir, GROUPS_FILE), 'utf8'))
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

export function writeGroups(dir, groups) {
  const whole = (v) => Number.isInteger(v) && v > 0
  if (!Array.isArray(groups) || groups.length > MOST || groups.some((g) => !whole(g?.id) || typeof g.name !== 'string' || !Array.isArray(g.features) || g.features.length > 5000 || !g.features.every(whole))) throw bad('The groups are [{ id, name, features: [ids], folded }].')
  const list = groups.map((g) => ({ id: g.id, name: g.name.slice(0, 120), features: g.features, folded: g.folded === true }))
  if (list.length) writeFileAtomic(path.join(dir, GROUPS_FILE), JSON.stringify(list))
  else fs.rmSync(path.join(dir, GROUPS_FILE), { force: true })
  return { groups: list }
}

/** What may wait to be built with others: changes to what stands, none that needs the part built to be picked on; and a sketch's steps, which sketch-edit.js sends in one go. */
export const WAITS = new Set(['reverse_feature_update', 'reverse_feature_suppress', 'reverse_feature_move', 'reverse_feature_remove', 'reverse_parameter_set', 'reverse_sketch_edit'])

/** Calls that waited, checked, as the engine's batch takes them: built once, at the last; none of them where one is refused. */
export function togetherArgs(calls, check) {
  if (!Array.isArray(calls) || !calls.length || calls.length > MOST) throw bad(`Give the changes that wait, up to ${MOST}.`)
  const list = calls.map(({ tool, args } = {}) => {
    if (!WAITS.has(tool)) throw bad(`${tool ?? 'A step without a name'} cannot wait for others.`)
    const { args: checked, refused } = check(tool, args ?? {})
    if (refused) throw bad(refused)
    return { tool, arguments: checked }
  })
  return { calls: list, build: 'end' }
}

/** Which of them the engine refused, and why: { index, error }; null where all are done. */
export function refusedOf(json) {
  const list = json?.results ?? []
  const at = json?.failed?.index ?? list.findIndex((r) => r?.ok === false && !r.undone)
  if (!(at >= 0)) return null
  const e = json?.failed?.error ?? list[at]?.error
  return { index: at, error: e?.message ?? String(e ?? 'It was refused.') }
}
