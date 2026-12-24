// SPDX-License-Identifier: AGPL-3.0-only
// What a part costs with the AI model, before it runs, and what this month's
// parts have cost (AUDIT F3).
//
// The estimate, best first: what this model cost on past parts here (their
// job records, by model); else the model's price — the table the spend limit
// uses for Claude (llm.js), the price OpenRouter lists — times the tokens a
// past part took here with any model, or a stated default when none has run.
// A model on this computer costs nothing. Never more than the spend limit per
// run, which stops the model there.
//
// The month: every run's spend is written to jobs/spend.jsonl as it ends
// (jobs.js), and added up by calendar month. A monthly limit in Settings
// (llm.maxMonthUsd, 0 for none) stops new runs with a paid model once the
// month's spend reaches it, and a run's own limit is held to what is left.

import fs from 'node:fs'
import path from 'node:path'
import { PROVIDERS } from './providers.js'
import { ANTHROPIC_PRICES_AS_OF, anthropicPrice, listModels, runsHere } from './llm.js'

/** A typical part's tokens when no part has been run here yet: read (the conversation, sent again each turn) and written. */
export const TYPICAL_TOKENS = { input: 1_500_000, output: 50_000 }
/** Of what a Claude run reads, the share read back from its prompt cache: most of each turn is the conversation so far. */
export const CACHED_SHARE = 0.85
/** A past run counts towards the estimate once the model took this many turns: fewer, it stopped early. */
const MIN_TURNS = 3
/** The file each run's spend is added to. */
export const LEDGER = 'spend.jsonl'

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null
}

/** The label a model's spend is recorded under (agent.js usage.byModel): "OpenRouter · openai/gpt-6.1-sol". */
export function modelLabel(provider, model) {
  const info = PROVIDERS[provider]
  return info ? `${info.label} · ${model || info.defaultModel || ''}` : ''
}

/**
 * About what one part costs with this model, in US dollars.
 * jobs: the job records (job.usage: the last run's, by model); price: { input, output, readShare? } per million
 * tokens, or null; local: the model runs on this computer. Returns { usd, basis, runs, tokens, capped, limit }:
 * basis 'local' ($0), 'past' (this model's past parts, runs of them), 'price' (its price times tokens, from
 * runs past parts of any model or the default when 0), or 'unknown' (no price known: usd null).
 */
export function estimatePart({ provider, model, local = false, jobs = [], price = null, maxCostUsd = 0 }) {
  const limit = Number(maxCostUsd) > 0 ? Number(maxCostUsd) : 0
  const cap = (usd, rest) => ({ usd: limit && usd > limit ? limit : usd, capped: Boolean(limit && usd > limit), limit, ...rest })
  if (local) return { usd: 0, basis: 'local', runs: 0, tokens: null, capped: false, limit }
  const label = modelLabel(provider, model)
  const used = jobs.map((j) => j?.usage).filter((u) => u && (u.turns ?? 0) >= MIN_TURNS)
  const same = used.map((u) => u.byModel?.[label]).filter((u) => u && u.costKnown && (u.turns ?? 0) >= MIN_TURNS)
  if (same.length) return cap(median(same.map((u) => u.cost)), { basis: 'past', runs: same.length, tokens: null })
  if (!price || !(Number(price.input) >= 0) || !(Number(price.output) >= 0)) return { usd: null, basis: 'unknown', runs: 0, tokens: null, capped: false, limit }
  const tokens = used.length ? { input: median(used.map((u) => u.input ?? 0)), output: median(used.map((u) => u.output ?? 0)) } : { ...TYPICAL_TOKENS }
  // Claude's cache: written once at 1.25 × the input price, read back at its share of it (llm.js anthropicCost).
  const inPrice = price.readShare != null ? price.input * ((1 - CACHED_SHARE) * 1.25 + CACHED_SHARE * price.readShare) : price.input
  const usd = (tokens.input * inPrice + tokens.output * price.output) / 1e6
  return cap(Number(usd.toFixed(4)), { basis: 'price', runs: used.length, tokens })
}

/** What a photo of 1280 pixels is read as, tokens: about its pixels over 750 (Anthropic's own rule; the others count less). */
export const PHOTO_TOKENS = 1700
/** A run's turns when none has run here yet. */
const TYPICAL_TURNS = 40

/**
 * About what reference photos add to a part's cost, US dollars: they stay with the conversation, so every turn reads
 * them again. null where the model's price is not known.
 */
export function photosCost(n, { jobs = [], price = null } = {}) {
  if (!n) return 0
  if (!price || !(Number(price.input) >= 0)) return null
  const turns = median(jobs.map((j) => j?.usage?.turns ?? 0).filter((t) => t >= MIN_TURNS)) ?? TYPICAL_TURNS
  const once = n * PHOTO_TOKENS
  const reads = price.readShare != null ? 1.25 + (turns - 1) * price.readShare : turns
  return Number(((once * reads * price.input) / 1e6).toFixed(4))
}

const listed = new Map() // provider|baseUrl → { at, models }
const LISTED_MS = 6 * 3600e3

/**
 * A model's price per million tokens, or null when none is known: Claude's from the table the spend limit uses,
 * a model OpenRouter lists from its list (asked at most every six hours). list: for tests, in place of asking.
 */
export async function priceOf(settings, provider, model, { list = listModels } = {}) {
  const info = PROVIDERS[provider]
  if (!info) return null
  const id = model || info.defaultModel || ''
  const yours = settings.priceFor?.(provider, id)
  if (yours) return yours
  if (info.kind === 'anthropic') return anthropicPrice(id)
  if (provider !== 'openrouter' || !id) return null
  const baseUrl = settings.baseUrlFor(provider)
  const key = `${provider}|${baseUrl}`
  let hit = listed.get(key)
  if (!hit || Date.now() - hit.at > LISTED_MS) {
    try {
      hit = { at: Date.now(), models: await list({ provider, apiKey: settings.keyFor(provider), baseUrl }) }
      listed.set(key, hit)
    } catch {
      return null
    }
  }
  const m = hit.models.find((x) => x.id === id)
  if (!(m?.price && Number.isFinite(m.price.input) && Number.isFinite(m.price.output))) return null
  // Claude through OpenRouter reads its history from the prompt cache (llm.js, PLAN COST-2: 92 % of what a run read,
  // measured): priced as Claude direct is, the read share from OpenRouter's own list.
  const cached = /^anthropic\//.test(id) && Number.isFinite(m.price.cacheRead) && m.price.input > 0
  return { input: m.price.input, output: m.price.output, ...(cached ? { readShare: m.price.cacheRead / m.price.input } : {}) }
}

/**
 * Where a model's cost comes from, for the page (PLAN COST-1, COST-4): 'local' (nothing to pay), 'yours' (the price
 * given in Settings), 'table' (Claude, from Anthropic's list of asOf), 'provider' (OpenRouter says what each call
 * costs), or 'none' (nothing says it: the spend limits cannot stop a run; a token limit can).
 */
export function costSource(settings, provider, model) {
  const info = PROVIDERS[provider]
  if (!info) return { source: 'none' }
  if (runsHere(settings, provider, model)) return { source: 'local' }
  const id = model || info.defaultModel || ''
  if (settings.priceFor?.(provider, id)) return { source: 'yours' }
  if (info.kind === 'anthropic') return anthropicPrice(id) ? { source: 'table', asOf: ANTHROPIC_PRICES_AS_OF } : { source: 'none', unlisted: true }
  if (/openrouter\.ai/.test(settings.baseUrlFor(provider))) return { source: 'provider' }
  return { source: 'none' }
}

/** Whether a run would pay a model: one is set up and runs away from this computer. */
export function paidModel(settings) {
  const s = settings.get()
  if (!s?.pipeline?.useLlm || !s.llm?.provider) return false
  // The person's own AI agent over the app's MCP server (external.js): on their account, not the app's.
  if (s.llm.provider === 'external') return false
  return !runsHere(settings, s.llm.provider, s.llm.model)
}

/**
 * The paid models a run with these settings may call, each by its label (modelLabel): { main, others }. main: the model
 * that makes the part, or null where the app pays none; others: the second opinion and the fallback set up beside it
 * (pipeline.js), asked only where a model makes the part. change: a change in words, which asks no second opinion.
 */
export function paidModels(settings, { change = false } = {}) {
  const s = settings?.get?.() ?? {}
  if (!s.pipeline?.useLlm || !PROVIDERS[s.llm?.provider]) return { main: null, others: [] }
  const main = paidModel(settings) ? modelLabel(s.llm.provider, s.llm.model) : null
  const others = []
  const r = s.reviewer
  if (!change && r?.enabled && PROVIDERS[r.provider] && !runsHere(settings, r.provider, r.model)) others.push(modelLabel(r.provider, r.model))
  const f = s.fallback
  // As llm.js fallbackFor has it: after a model on this computer, one in the cloud is called only where that was allowed.
  if (f?.enabled && PROVIDERS[f.provider] && !runsHere(settings, f.provider, f.model) && (main || f.cloudOk === true)) others.push(modelLabel(f.provider, f.model))
  return { main, others: [...new Set(others)].filter((x) => x !== main) }
}

const monthOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`

/** The spend of every run written so far, oldest first: [{ t, id, cost, costKnown }]. */
export function readLedger(dir) {
  let text
  try {
    text = fs.readFileSync(path.join(dir, LEDGER), 'utf8')
  } catch {
    return null
  }
  const out = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const e = JSON.parse(line)
      if (e && typeof e.t === 'string' && Number.isFinite(e.cost)) out.push(e)
    } catch {
      /* a line cut short by a crash: skipped */
    }
  }
  return out
}

/**
 * A run's spend, added to the ledger. The first time, the parts finished this month before there was a ledger
 * are written in first (what each part has spent: its runs are not told apart), so the month starts right.
 */
export function recordSpend(dir, { id, usage, at = new Date() }, jobs = []) {
  if (!usage || !(Number(usage.cost) > 0 || usage.costKnown === false)) return
  const file = path.join(dir, LEDGER)
  const lines = []
  if (!fs.existsSync(file)) {
    const now = monthOf(at)
    for (const j of jobs) {
      if (j.id === id || !j.spent || !(j.spent.cost > 0) || !j.finished || monthOf(new Date(j.finished)) !== now) continue
      lines.push({ t: j.finished, id: j.id, cost: j.spent.cost, costKnown: j.spent.costKnown !== false, before: true })
    }
  }
  lines.push({ t: at.toISOString(), id, cost: Number(Number(usage.cost ?? 0).toFixed(6)), costKnown: usage.costKnown !== false })
  fs.appendFileSync(file, lines.map((l) => `${JSON.stringify(l)}\n`).join(''))
}

/**
 * This calendar month's spend, and where it stands against the monthly limit:
 * { month: '2026-11', spent, known, runs, limit, left, reached }. With no ledger yet, the parts finished this month.
 */
export function monthSpend(dir, { limit = 0, jobs = [], now = new Date() } = {}) {
  const month = monthOf(now)
  const ledger = readLedger(dir)
  const entries = ledger ?? jobs.filter((j) => j.spent && j.finished).map((j) => ({ t: j.finished, cost: j.spent.cost ?? 0, costKnown: j.spent.costKnown !== false }))
  const mine = entries.filter((e) => monthOf(new Date(e.t)) === month)
  const spent = Number(mine.reduce((n, e) => n + (Number(e.cost) || 0), 0).toFixed(4))
  const cap = Number(limit) > 0 ? Number(limit) : 0
  return {
    month,
    spent,
    known: mine.every((e) => e.costKnown !== false),
    runs: mine.length,
    limit: cap,
    left: cap ? Math.max(0, Number((cap - spent).toFixed(4))) : null,
    reached: Boolean(cap && spent >= cap),
  }
}

/** Why a run may not start for the monthly limit, or null: the month's spend has reached it and the run would pay a model. */
export function monthRefusal(settings, month) {
  if (!month.reached || !paidModel(settings)) return null
  return `This month's AI model spend ($${month.spent.toFixed(2)}) has reached the monthly limit ($${month.limit.toFixed(2)}): no new run with a paid model starts until next month. Raise the limit in Settings → AI model, or use a model on this computer.`
}
