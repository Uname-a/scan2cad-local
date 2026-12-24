// SPDX-License-Identifier: AGPL-3.0-only
// A finished part's features left out, taken away or held back (STUDIO.md W48):
// the edits the Features tab makes beside its numbers, as Studio's History
// has them — suppress, bring back, delete, roll back to a feature — planned
// against the tree, made in the engine, and what they leave unbuilt told from
// what they were asked to leave out.

import { isGone } from './afresh.js'

/** The engine's refusal to delete a feature others are made on, in the list's words. */
const plain = (name, message) => {
  const users = message.match(/ is used by (.+?) — remove (that|those) first/)
  return users ? `${name} cannot be deleted: ${users[1]} ${users[2] === 'that' ? 'is' : 'are'} made on it. Delete ${users[2] === 'that' ? 'that' : 'those'} too, or put ${name} back` : null
}

const list = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0])

/** The kinds of edit made here. */
export const isStateEdit = (e) => ['suppress', 'remove', 'rollback'].includes(e?.type)

/**
 * The state edits among a change's, checked against the tree: { suppress, back, remove: [{ id, name }], rollback:
 * undefined | null | { id, name } }. suppress: { type, id, on }; remove: { type, id }; rollback: { type, after: a
 * feature's id, or null for all of them back }. What is wrong goes into problems.
 */
export function planStates(tree, edits, problems) {
  const plan = { suppress: [], back: [], remove: [], rollback: undefined }
  const seen = new Set()
  for (const e of edits.filter(isStateEdit)) {
    if (e.type === 'rollback' && e.after === null) {
      if (plan.rollback !== undefined) problems.push('Rolled back twice.')
      plan.rollback = null
      continue
    }
    const f = tree.features.find((x) => x.id === (e.type === 'rollback' ? e.after : e.id))
    if (!f) {
      problems.push(`No feature ${e.type === 'rollback' ? e.after : e.id}.`)
      continue
    }
    const it = { id: f.id, name: f.name }
    if (e.type === 'rollback') {
      if (plan.rollback !== undefined) problems.push('Rolled back twice.')
      plan.rollback = it
      continue
    }
    if (seen.has(f.id)) problems.push(`${f.name}: suppressed or deleted twice.`)
    seen.add(f.id)
    if (e.type === 'remove') plan.remove.push(it)
    else plan[e.on === false ? 'back' : 'suppress'].push(it)
  }
  if (plan.rollback && plan.remove.some((r) => r.id === plan.rollback.id)) problems.push(`${plan.rollback.name}: it is deleted, so the part cannot be rolled back to it.`)
  // The later ones first: what is made on another is gone before it.
  const at = new Map(tree.features.map((f, i) => [f.id, i]))
  plan.remove.sort((a, b) => at.get(b.id) - at.get(a.id))
  return plan
}

/** Those edits made: a line each. The engine's refusal is said with the feature it was of. */
export async function applyStates(call, plan) {
  const done = []
  const said = async (what, fn) => {
    try {
      await fn()
    } catch (err) {
      if (isGone(err)) throw err
      throw new Error(plain(what.replace(/ cannot be deleted$/, ''), err.message) ?? `${what}: ${err.message.replace(/^[a-z_]+: /, '')}`, { cause: err })
    }
  }
  for (const [items, on, word, why] of [[plan.back, false, 'brought back', 'cannot be brought back'], [plan.suppress, true, 'suppressed', 'cannot be suppressed']]) {
    if (!items.length) continue
    const names = list(items.map((x) => x.name))
    await said(`${names} ${why}`, () => call('reverse_feature_suppress', { features: items.map((x) => x.id), on }))
    done.push(`${word} ${names}`)
  }
  for (const f of plan.remove) {
    await said(`${f.name} cannot be deleted`, () => call('reverse_feature_remove', { feature: f.id, detail: 'none' }))
    done.push(`deleted ${f.name}`)
  }
  if (plan.rollback !== undefined) {
    await said('The part cannot be rolled back', () => call('reverse_feature_rollback', plan.rollback ? { after: plan.rollback.id, detail: 'none' } : { to: null, detail: 'none' }))
    done.push(plan.rollback ? `rolled back to ${plan.rollback.name}` : 'brought back the features rolled back')
  }
  return done
}

/**
 * Whether a feature is broken by a change: it built before (was: its status then) and does not now (f), and was not
 * asked to be left out. One asked to be brought back must build, whatever it was.
 */
export function brokenHere(f, was, plan) {
  if (f.status === 'ok') return false
  if (plan?.back.some((x) => x.id === f.id)) return f.status !== 'rolled back' || !plan.rollback
  if (was !== 'ok') return false
  if (f.status === 'suppressed') return !plan?.suppress.some((x) => x.id === f.id)
  if (f.status === 'rolled back') return !plan?.rollback
  return true
}

/** The engine's reason without the advice meant for whoever calls its tools ("… — build it again (reverse.feature.update …)"). */
export const reason = (message) => String(message).replace(/\s*—[^—]*\breverse\.[\s\S]*$/, '').slice(0, 300)

/** Features that need one suppressed or deleted, and what to do about it, in a sentence; '' where nothing was. */
export function needsWords(broken, plan) {
  if (!plan?.suppress.length && !plan?.remove.length) return ''
  const them = broken.length > 1 ? 'them' : 'it'
  const left = list([...plan.suppress, ...plan.remove].map((x) => x.name))
  return `${list(broken.map((b) => b.name))} cannot be built without ${left} (${broken.map((b) => b.message).join('; ')}). Suppress or delete ${them} too, or bring ${left} back`
}
