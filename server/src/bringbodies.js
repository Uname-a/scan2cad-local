// SPDX-License-Identifier: AGPL-3.0-only
// The bodies the CAD scripts bring in, read off the engine (PARITY.md X38; what they are: broughtin.js). The rollback
// bar is put just after each feature a script cannot build, the bodies it left there are exported as STEPs, and the
// session is put back as it was.

import fs from 'node:fs'
import path from 'node:path'
import { MOST_PACKED, packStep, touchedBy } from './broughtin.js'
import { bodyKeys, wholePlan } from './cadscript.js'
import { orElse } from './afresh.js'

const PROGRAMS = ['freecad', 'fusion']
/** A tree of this many features no script makes is a rare one; past it their bodies are left out and named, as before. */
const MOST = 24

/** The features whose bodies are still to be read: those the plans would bring in, and what they ask of beside them. */
export function bodiesWanted(tree) {
  const had = new Map((tree.brought ?? []).map((b) => [b.feature, b]))
  const key = bodyKeys(tree.features)
  const numberOf = (ref) => {
    const n = Number(String(key(typeof ref === 'number' ? Math.floor(ref) : ref)).replace(/^b/, ''))
    return Number.isFinite(n) ? Math.floor(n) : null
  }
  const wanted = new Set()
  const asked = new Set()
  for (const program of PROGRAMS) {
    const { steps } = wholePlan(tree, program, (f) => {
      if (had.has(f.id)) return had.get(f.id)
      asked.add(f.id)
      return { feature: f.id, bodies: touchedBy(f, numberOf).map((id) => ({ id, name: f.name, step: null })) }
    })
    for (const s of steps) if (s.kind === 'body' && !had.has(s.after)) wanted.add(s.after)
  }
  return { wanted, passed: [...asked].filter((id) => !wanted.has(id)) }
}

/** The bodies as they stood just after a feature: its entry of tree.brought, bodies null with why where they could not be read. */
async function bodiesAfter(f, { call, dir, key }) {
  await call('reverse_feature_rollback', { after: f.id, detail: 'none' })
  const all = (await call('session_state', {})).json?.plugins?.reverse?.bodies ?? []
  const there = [...new Set(all.map((b) => Math.floor(b.id)))]
  const numberOf = (ref) => {
    const n = Number(String(key(typeof ref === 'number' ? Math.floor(ref) : ref)).replace(/^b/, ''))
    return Number.isFinite(n) ? Math.floor(n) : null
  }
  const changed = new Set([...touchedBy(f, numberOf), ...(there.includes(f.id) ? [f.id] : [])])
  const mine = all.filter((b) => changed.has(Math.floor(b.id)))
  if (!mine.length) return { feature: f.id, bodies: null, why: 'the engine has no body of it' }
  const bodies = []
  for (const b of mine.filter((x) => x.closed)) {
    const file = path.join(dir, `.after-${f.id}-${b.id}.step`)
    try {
      await call('reverse_export_step', { path: file, bodies: [b.id] })
      const step = packStep(fs.readFileSync(file, 'latin1'))
      if (step.length > MOST_PACKED) return { feature: f.id, bodies: null, why: 'its body is too large for a script' }
      bodies.push({ id: b.id, name: b.name, step })
    } finally {
      fs.rmSync(file, { force: true })
    }
  }
  return { feature: f.id, bodies, there }
}

/**
 * The tree with the bodies its scripts bring in (tree.brought), for a part whole in the engine's session, which is as it
 * was after. What cannot be read is left out, and its step named as missing. stopped(err): an error that ends the run.
 */
export async function bringBodies({ tree, call, dir, log = () => {}, stopped = () => false }) {
  const key = bodyKeys(tree.features)
  const had = new Map()
  const now = () => ({ ...tree, ...(had.size ? { brought: [...had.values()] } : {}) })
  let mark = null
  try {
    for (;;) {
      const { wanted, passed } = bodiesWanted(now())
      const next = tree.features.filter((f) => wanted.has(f.id))
      if (!next.length) {
        for (const id of passed) had.set(id, { feature: id, bodies: [] })
        return now()
      }
      if (had.size + next.length > MOST) return tree
      mark ??= (await call('history_checkpoint', {})).json?.checkpoint
      if (!mark) return tree
      for (const f of next) {
        try {
          had.set(f.id, await bodiesAfter(f, { call, dir, key }))
        } catch (err) {
          if (stopped(err)) throw err
          log(`The body after "${f.name}" could not be read for the CAD scripts: ${err.message}`)
          had.set(f.id, { feature: f.id, bodies: null, why: err.message })
        }
      }
    }
  } finally {
    if (mark) {
      const back = await call('history_restore', { checkpoint: mark }).catch(orElse(null))
      if (!back) await call('reverse_feature_rollback', { to: null, detail: 'none' })
    }
  }
}
