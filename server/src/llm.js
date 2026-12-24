// SPDX-License-Identifier: AGPL-3.0-only
// One chat-with-tools interface over every provider. Messages are kept in a
// neutral form and converted per request:
//   { role: 'user', content: [{ type: 'text', text } | { type: 'image', mime, data }] }
//   { role: 'assistant', text, toolCalls: [{ id, name, args }], raw? }
//   { role: 'tool', results: [{ id, name, content, isError }], images: [{ mime, data }] }
// The history is append-only (never edited), so provider-side prompt caches
// and Claude's preserved thinking stay valid across the loop.

import http from 'node:http'
import https from 'node:https'
import zlib from 'node:zlib'
import Anthropic from '@anthropic-ai/sdk'
import { PROVIDERS, providerInfo, isCloudModel, isLocalUrl } from './providers.js'
import { runnerKeyFor } from './runnerKeys.js'

export class LlmError extends Error {
  constructor(message, { status, retryable = false, provider, retryAfterMs = null, refusal = false } = {}) {
    super(message)
    this.status = status
    this.retryable = retryable
    this.provider = provider
    this.retryAfterMs = retryAfterMs
    /** The model declined to answer (not an error of the provider's). */
    this.refusal = refusal
  }
}

/**
 * The wait before a call is tried again, cut short (AUDIT-2026-11-30 L6): by a cancel (signal), which fails the call
 * as the cancelled call itself would, and by stopWaiting (a pause asked), which fails it with code 'wait-stopped' so
 * the run can stop at the point it stood before the call. Up to two minutes otherwise.
 */
export function waitToRetry(ms, { signal = null, stopWaiting = null } = {}) {
  return new Promise((resolve, reject) => {
    let timer = null
    const done = (then) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      stopWaiting?.removeEventListener('abort', onStop)
      then()
    }
    const onAbort = () => done(() => reject(signal.reason ?? Object.assign(new Error('This operation was aborted'), { name: 'AbortError' })))
    const onStop = () => done(() => reject(Object.assign(new LlmError('Stopped waiting to try the model again: a pause was asked.'), { code: 'wait-stopped' })))
    if (signal?.aborted) return onAbort()
    if (stopWaiting?.aborted) return onStop()
    timer = setTimeout(() => done(resolve), ms)
    signal?.addEventListener('abort', onAbort, { once: true })
    stopWaiting?.addEventListener('abort', onStop, { once: true })
  })
}

/**
 * The longest one model call may take before it is given up and tried again: a stalled connection otherwise holds the
 * job, and an overnight batch, for ever. A model on this computer may write slowly on its processor: an hour.
 */
export const CALL_TIMEOUT_MS = { cloud: 15 * 60 * 1000, local: 60 * 60 * 1000 }

/** A Retry-After header in milliseconds (seconds or an HTTP date), at most 2 minutes; null when absent or unreadable. */
export function retryAfterMs(value, now = Date.now()) {
  if (value == null || value === '') return null
  const s = Number(value)
  const ms = Number.isFinite(s) ? s * 1000 : Date.parse(value) - now
  return Number.isFinite(ms) && ms >= 0 ? Math.min(ms, 120000) : null
}

/** Whether a failed call is worth trying again: the provider said so, the network failed, or the call timed out. Not a bug in this code. */
export function isRetryable(err) {
  if (err instanceof LlmError) return err.retryable
  if (err?.name === 'TimeoutError') return true
  // fetch() throws TypeError("fetch failed") with the network's error as its cause; any other TypeError is a bug.
  return err?.name === 'TypeError' && err.message === 'fetch failed'
}

/** A model name the provider does not know: OpenRouter and others say so with a 400, not a 404. */
const UNKNOWN_MODEL = /\bmodel\b.*\b(not (a )?valid|not found|does not exist|doesn't exist|unknown|not available|not supported)\b|\b(unknown|invalid|no such|not (a )?valid) model\b|no endpoints found/i

/** What providers say when they refuse a key with a 400 (Google's "API key not valid") or in words alone. */
const KEY_REFUSED = /\bapi[ _-]?key\b.{0,40}\b(expired|invalid|not valid|revoked|incorrect|disabled|deactivated|refused|rejected)\b|\b(invalid|incorrect|expired|revoked)\b.{0,20}\b(api[ _-]?key|auth(entication)? token|credentials)\b|\bunauthori[sz]ed\b|no auth credentials|authentication (failed|error)/i

/**
 * Whether the provider refused the key (AUDIT Q4): a 401 or 403, or a 400 that says the key is wrong — from any
 * provider. Not a rate limit, the model declining, nor a cancel.
 */
export function isKeyRefused(err) {
  if (!err || err.name === 'AbortError' || err.code === 'cancelled' || err.refusal) return false
  const status = Number(err.status)
  if (status === 401 || status === 403) return true
  if (status === 429 || status >= 500) return false
  return (status === 400 || !status) && err instanceof LlmError && KEY_REFUSED.test(err.message ?? '')
}

/**
 * Why a failed call, its retries spent, should hand the run to the fallback model (AUDIT F6), or null when it should
 * not: a provider down (5xx, 408), rate-limited past its wait (429), unreachable or too slow, a key refused (401,
 * 403), a model it does not know, or the model declining. Not a bad request of this app's own, nor a cancel.
 */
export function fallbackReason(err) {
  if (!err || err.name === 'AbortError' || err.code === 'cancelled') return null
  if (err.refusal) return 'refused'
  const status = Number(err.status)
  if (status === 429) return 'rate-limited'
  if (isKeyRefused(err)) return 'key refused'
  if (status === 404 || (status === 400 && UNKNOWN_MODEL.test(err.message))) return 'model not found'
  if (status >= 500 || status === 408) return 'down'
  if (isRetryable(err)) return 'unreachable'
  return null
}

/**
 * Whether an answer stopped at the output limit, so its last part is cut off (AUDIT-2026-11-30 L3): finish_reason
 * "length" on chat-completions APIs, stop_reason "max_tokens" from Claude, or "model_context_window_exceeded" (the
 * context filled while it wrote).
 */
export function cutAtLimit(stop) {
  return stop === 'length' || stop === 'max_tokens' || stop === 'model_context_window_exceeded'
}

/** A body as sent, decoded where the server compressed it although not asked to. */
function decoded(buf, encoding) {
  const e = String(encoding || '').trim().toLowerCase()
  if (e === 'gzip' || e === 'x-gzip' || e === 'deflate') return zlib.unzipSync(buf)
  if (e === 'br') return zlib.brotliDecompressSync(buf)
  return buf
}

/**
 * A JSON POST answered whole, over node:http rather than fetch (AUDIT-2026-11-30 L1). fetch gives up when no
 * headers come within 300 s (undici's headersTimeout, which fetch gives no way to change without the undici
 * package), and a chat-completions call that is not streamed has its headers sent only with the whole answer: a
 * model on this computer writing on its processor passed five minutes at about 2,600 tokens, so every try failed
 * there and the call's own limit (CALL_TIMEOUT_MS) was never reached. Here only the signal ends the call: the
 * person's cancel, or the call's time limit, rejected with its reason as fetch does. A network failure is a
 * TypeError "fetch failed" with the network's error as its cause, as from fetch, so isRetryable and fallbackReason
 * read it the same. A new connection each call (no agent's idle timeout on a socket held for an hour).
 * Answers { status, ok, headers: { get }, text() }, the part of a fetch Response the callers read.
 */
export function postJson(url, { headers = {}, body = '', signal } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    let u
    try {
      u = new URL(url)
    } catch {
      return reject(new TypeError(`Invalid URL: ${url}`))
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return reject(new TypeError('fetch failed', { cause: new Error(`unknown scheme ${u.protocol}`) }))
    const data = Buffer.from(body)
    let settled = false
    const done = (fn, value) => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', onAbort)
      fn(value)
    }
    const failed = (err) => done(reject, signal?.aborted ? signal.reason : new TypeError('fetch failed', { cause: err }))
    const req = (u.protocol === 'https:' ? https : http).request(u, { method: 'POST', agent: false, headers: { ...headers, 'Content-Length': data.length } }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('error', failed)
      res.on('end', () => {
        let text
        try {
          text = decoded(Buffer.concat(chunks), res.headers['content-encoding']).toString('utf8')
        } catch (err) {
          return failed(err)
        }
        const status = res.statusCode
        const get = (name) => {
          const v = res.headers[String(name).toLowerCase()]
          return v == null ? null : Array.isArray(v) ? v.join(', ') : String(v)
        }
        done(resolve, { status, ok: status >= 200 && status < 300, headers: { get }, text: async () => text })
      })
    })
    req.on('error', failed)
    function onAbort() {
      done(reject, signal.reason)
      req.destroy()
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    req.end(data)
  })
}

/** How a chat-completions call is sent: postJson, replaced by the tests with a stand-in. */
export const transport = { post: postJson }

function safeParse(s) {
  if (s && typeof s === 'object') return s
  try {
    return JSON.parse(s || '{}')
  } catch {
    return { __unparsed: String(s) }
  }
}

// ---------------------------------------------------------------- OpenAI-compatible

export function toOpenAiMessages(system, messages, vision) {
  const out = [{ role: 'system', content: system }]
  for (const m of messages) {
    if (m.role === 'user') {
      const parts = m.content.flatMap((c) => {
        if (c.type === 'text') return [{ type: 'text', text: c.text }]
        if (c.type === 'image' && vision) return [{ type: 'image_url', image_url: { url: `data:${c.mime};base64,${c.data}` } }]
        return []
      })
      out.push({ role: 'user', content: parts.length === 1 && parts[0].type === 'text' ? parts[0].text : parts })
    } else if (m.role === 'assistant') {
      // An answer with neither text nor a tool call still says something (AUDIT-2026-11-30 L5): an assistant message
      // with null content and no tool_calls is refused. With tool calls, null is the form OpenAI gives itself.
      const msg = { role: 'assistant', content: m.text || (m.toolCalls?.length ? null : '(no answer)') }
      if (m.toolCalls?.length) {
        msg.tool_calls = m.toolCalls.map((t) => ({ id: t.id, type: 'function', function: { name: t.name, arguments: JSON.stringify(t.args ?? {}) } }))
      }
      if (m.raw?.reasoning_details) msg.reasoning_details = m.raw.reasoning_details
      out.push(msg)
    } else if (m.role === 'tool') {
      for (const r of m.results) out.push({ role: 'tool', tool_call_id: r.id, content: r.content })
      // Tool messages carry text only on most compatible APIs: pictures follow as a user turn.
      if (vision && m.images?.length) {
        out.push({
          role: 'user',
          content: [
            { type: 'text', text: 'Pictures returned by the tool calls above:' },
            ...m.images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mime};base64,${i.data}` } })),
          ],
        })
      }
    }
  }
  return out
}

/** OpenAI's own reasoning effort for the app's Effort setting: theirs stops at high. */
const OPENAI_EFFORT = { low: 'low', medium: 'medium', high: 'high', xhigh: 'high', max: 'high' }

/** The OpenAI models (by address and name) that refused reasoning_effort: asked without it from then on. */
const noEffort = new Set()

/**
 * The body of a chat-completions call. OpenAI itself (api.openai.com, AUDIT
 * A12) takes max_completion_tokens — its reasoning models refuse max_tokens —
 * and the Effort setting as reasoning_effort, left off for a model that
 * refused it. Every other server keeps max_tokens, OpenRouter included (it
 * passes the right field on), and no effort: what they make of one differs.
 */
export function openAiBody(cfg, { system, messages, tools }) {
  const isOpenAi = /(^|\/\/)api\.openai\.com(\/|$)/.test(cfg.baseUrl)
  const body = { model: cfg.model, messages: toOpenAiMessages(system, messages, cfg.vision) }
  if (isOpenAi) body.max_completion_tokens = cfg.maxOutputTokens || 16000
  else body.max_tokens = cfg.maxOutputTokens || 16000
  if (isOpenAi && OPENAI_EFFORT[cfg.effort] && !noEffort.has(`${cfg.baseUrl}|${cfg.model}`)) body.reasoning_effort = OPENAI_EFFORT[cfg.effort]
  // The built-in runner's own sampling fields (pipeline.js RUNNER_SAMPLING); never the request's own fields.
  if (cfg.sampling && typeof cfg.sampling === 'object') for (const [k, v] of Object.entries(cfg.sampling)) if (!(k in body)) body[k] = v
  if (tools?.length) {
    body.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }))
    body.tool_choice = 'auto'
  }
  return body
}

async function openAiChat(cfg, req) {
  const { signal } = req
  const isOpenRouter = /openrouter\.ai/.test(cfg.baseUrl)
  const body = openAiBody(cfg, req)
  if (isOpenRouter) body.usage = { include: true }
  // Claude through OpenRouter: its automatic prompt cache (PLAN COST-2). The breakpoint follows the conversation, so
  // each turn reads the history before it at a tenth of the price; OpenRouter's reported cost includes the discount.
  if (isOpenRouter && /^anthropic\//.test(cfg.model)) body.cache_control = { type: 'ephemeral' }
  const headers = { 'Content-Type': 'application/json' }
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`
  if (isOpenRouter) headers['X-Title'] = 'scanlocal'
  // Cancelled by the person, or given up after the call's time limit (CALL_TIMEOUT_MS): a TimeoutError, tried again.
  const limit = cfg.timeoutMs ? AbortSignal.timeout(cfg.timeoutMs) : null
  // Not fetch, which gives up at five minutes without headers whatever the limit (postJson, AUDIT-2026-11-30 L1).
  const res = await transport.post(`${cfg.baseUrl}/chat/completions`, { headers, body: JSON.stringify(body), signal: signal && limit ? AbortSignal.any([signal, limit]) : signal || limit })
  const raw = await res.text()
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    throw new LlmError(`${res.status} from ${cfg.baseUrl}: ${raw.slice(0, 300)}`, { status: res.status, retryable: res.status >= 500 || res.status === 429, retryAfterMs: retryAfterMs(res.headers.get('retry-after')) })
  }
  if (!res.ok || data.error) {
    const msg = data.error?.message || data.error || raw.slice(0, 300)
    // An error inside a 200 (OpenRouter passes the upstream's on): its own code, where it gives one, is the status.
    const code = Number(data.error?.code)
    const status = res.ok && code >= 400 && code < 600 ? code : res.status
    // A model that takes no reasoning effort (an older one): asked again without it, and from then on.
    if (status === 400 && body.reasoning_effort && /reasoning[_.]effort/i.test(typeof msg === 'string' ? msg : JSON.stringify(msg))) {
      noEffort.add(`${cfg.baseUrl}|${cfg.model}`)
      return openAiChat(cfg, req)
    }
    throw new LlmError(`${status}: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`, {
      status,
      retryable: status >= 500 || status === 429 || status === 408,
      retryAfterMs: retryAfterMs(res.headers.get('retry-after')),
    })
  }
  const choice = data.choices?.[0]
  if (!choice) throw new LlmError('The provider answered with no choices.', { retryable: true })
  const m = choice.message ?? {}
  // A refusal said as such (OpenAI's message.refusal, a content filter), with nothing else to go on.
  if (!m.tool_calls?.length && !m.content && (typeof m.refusal === 'string' || choice.finish_reason === 'content_filter')) {
    throw new LlmError(`The model declined${typeof m.refusal === 'string' && m.refusal ? `: ${m.refusal.slice(0, 300)}` : ' (content filter)'}.`, { refusal: true })
  }
  const toolCalls = (m.tool_calls ?? []).map((t, i) => ({
    id: t.id || `call_${Date.now()}_${i}`,
    name: t.function?.name,
    args: safeParse(t.function?.arguments),
  }))
  return {
    text: typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.map((c) => c.text ?? '').join('') : '',
    toolCalls,
    stop: choice.finish_reason,
    cut: cutAtLimit(choice.finish_reason),
    raw: m.reasoning_details ? { reasoning_details: m.reasoning_details } : undefined,
    usage: {
      input: data.usage?.prompt_tokens ?? 0,
      output: data.usage?.completion_tokens ?? 0,
      cost: typeof data.usage?.cost === 'number' ? data.usage.cost : null,
    },
  }
}

async function openAiModels(cfg) {
  const headers = {}
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`
  const res = await fetch(`${cfg.baseUrl}/models`, { headers, signal: AbortSignal.timeout(20000) })
  if (!res.ok) throw new LlmError(`${res.status} listing models: ${(await res.text()).slice(0, 200)}`, { status: res.status })
  const data = await res.json()
  const list = data.data ?? data.models ?? []
  return list
    .map((m) => ({
      id: m.id ?? m.name,
      name: m.name ?? m.id,
      tools: Array.isArray(m.supported_parameters) ? m.supported_parameters.includes('tools') : null,
      vision: Array.isArray(m.architecture?.input_modalities) ? m.architecture.input_modalities.includes('image') : null,
      context: m.context_length ?? null,
      // A cache read's price where the list gives it (OpenRouter: input_cache_read), for the estimate (cost.js priceOf).
      price: m.pricing ? { input: Number(m.pricing.prompt) * 1e6, output: Number(m.pricing.completion) * 1e6, ...(m.pricing.input_cache_read != null ? { cacheRead: Number(m.pricing.input_cache_read) * 1e6 } : {}) } : null,
    }))
    .filter((m) => m.id)
    .sort((a, b) => a.id.localeCompare(b.id))
}

// ---------------------------------------------------------------- Anthropic

export function toAnthropicMessages(messages, vision) {
  const out = []
  for (const m of messages) {
    if (m.role === 'user') {
      out.push({
        role: 'user',
        content: m.content.flatMap((c) => {
          if (c.type === 'text') return [{ type: 'text', text: c.text }]
          if (c.type === 'image' && vision) return [{ type: 'image', source: { type: 'base64', media_type: c.mime, data: c.data } }]
          return []
        }),
      })
    } else if (m.role === 'assistant') {
      // The response's own blocks, thinking and fallback blocks included, go back unchanged. An answer with nothing
      // in it (no blocks, or only empty text) is given a word (AUDIT-2026-11-30 L5): Claude refuses an assistant
      // message with empty content anywhere but last.
      const said = (content) => (content.some((b) => b?.type !== 'text' || b.text) ? content : [{ type: 'text', text: '(no answer)' }])
      if (Array.isArray(m.raw?.anthropicContent)) out.push({ role: 'assistant', content: said(m.raw.anthropicContent) })
      else {
        const content = []
        if (m.text) content.push({ type: 'text', text: m.text })
        for (const t of m.toolCalls ?? []) content.push({ type: 'tool_use', id: t.id, name: t.name, input: t.args ?? {} })
        out.push({ role: 'assistant', content: said(content) })
      }
    } else if (m.role === 'tool') {
      const images = vision ? (m.images ?? []).map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data: i.data } })) : []
      out.push({
        role: 'user',
        content: m.results.map((r, idx) => ({
          type: 'tool_result',
          tool_use_id: r.id,
          is_error: Boolean(r.isError),
          // Pictures ride with the last result of the turn.
          content: [{ type: 'text', text: r.content || '(empty)' }, ...(idx === m.results.length - 1 ? images : [])],
        })),
      })
    }
  }
  return out
}

/** The day Anthropic's prices below were read from its list: shown beside the limits (PLAN COST-4). */
export const ANTHROPIC_PRICES_AS_OF = '2026-11-03'

/**
 * Anthropic's list prices, US dollars per million tokens (first-party API, as published on 3 November 2026):
 * [input, output, cache read as a share of input]. Anthropic does not say what a call cost, so the spend limit
 * works from these. A model not here is priced at null: the limit then says it cannot apply, as before.
 * Cache writes are 1.25 × input (the 5-minute cache this app asks for), 2 × for the 1-hour one.
 */
const ANTHROPIC_PRICES = {
  'claude-fable-5-2': [8, 40, 0.025],
  'claude-mythos-5-2': [8, 40, 0.025],
  'claude-fable-5-1': [10, 50, 0.025],
  'claude-mythos-5-1': [10, 50, 0.025],
  'claude-fable-5': [10, 50, 0.1],
  'claude-opus-5-5': [4, 20, 0.05],
  'claude-opus-5': [5, 25, 0.1],
  'claude-opus-4-8': [5, 25, 0.1],
  'claude-opus-4-7': [5, 25, 0.1],
  'claude-opus-4-6': [5, 25, 0.1],
  'claude-sonnet-5-5': [2, 10, 0.05],
  'claude-sonnet-5': [2, 10, 0.1],
  'claude-sonnet-4-6': [3, 15, 0.1],
  'claude-haiku-5-5': [0.1, 0.5, 0.1], // prompts over 100 000 tokens: 0.5 and 2.5 (below)
  'claude-haiku-4-5': [1, 5, 0.1],
}

/** A Claude model's list price per million tokens, { input, output, readShare } (a cache read's share of input), or null (cost.js). */
export function anthropicPrice(model) {
  const id = Object.keys(ANTHROPIC_PRICES).find((k) => model === k || String(model).startsWith(`${k}-20`))
  if (!id) return null
  const [input, output, readShare] = ANTHROPIC_PRICES[id]
  return { input, output, readShare }
}

/** What an Anthropic call cost in US dollars, from its usage block; null for a model not in the table. */
export function anthropicCost(model, u = {}) {
  const id = Object.keys(ANTHROPIC_PRICES).find((k) => model === k || String(model).startsWith(`${k}-20`))
  if (!id) return null
  let [inPrice, outPrice, readShare] = ANTHROPIC_PRICES[id]
  const plain = u.input_tokens ?? 0
  const read = u.cache_read_input_tokens ?? 0
  const written = u.cache_creation_input_tokens ?? 0
  const written1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0
  if (id === 'claude-haiku-5-5' && plain + read + written > 100000) [inPrice, outPrice] = [0.5, 2.5]
  const dollars = plain * inPrice + read * inPrice * readShare + (written - written1h) * inPrice * 1.25 + written1h * inPrice * 2 + (u.output_tokens ?? 0) * outPrice
  return dollars / 1e6
}

/** Server-side refusal fallbacks exist for these; the request opts in. */
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5'])

/**
 * A Claude model's version as a number (4.5 → 405, Opus 4 → 400, Claude 3.7 Sonnet → 307), from its id in either
 * naming ("claude-opus-4-5-20251101", "claude-3-7-sonnet-20250219"); null for a name without one (Fable, Mythos, a
 * name of a server's own), which is taken as current. Exported for its tests.
 */
export function claudeVersion(model) {
  const id = String(model ?? '').toLowerCase()
  // A minor version is one or two digits: "-20250514" after "opus-4" is a date, not a minor.
  let m = id.match(/claude-(?:opus|sonnet|haiku)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/)
  if (!m) m = id.match(/claude-(\d{1,2})(?:-(\d{1,2}))?-(?:opus|sonnet|haiku)/)
  if (!m) return null
  return Number(m[1]) * 100 + Number(m[2] ?? 0)
}

/** Thinking tokens for the Effort setting, where a model takes a budget rather than an effort. */
const THINKING_BUDGET = { low: 2048, medium: 8000, high: 16000, xhigh: 24000, max: 32000 }

/**
 * The thinking and effort settings a Claude model takes (AUDIT-2026-11-30 L5). Adaptive thinking and an effort are
 * taken from Claude 4.6 on (and by a model whose name gives no version). Older ones refuse both: they think with a
 * budget (from the Effort setting, at most half the output limit, at least the 1,024 Anthropic asks for, else not at
 * all), and take no effort — but Opus 4.5, which takes low, medium or high. Claude 3 before 3.7 does not think.
 */
export function claudeThinking(model, effort = 'high', maxTokens = 64000) {
  const v = claudeVersion(model)
  const level = THINKING_BUDGET[effort] ? effort : 'high'
  if (v == null || v >= 406) return { thinking: { type: 'adaptive' }, output_config: { effort: level } }
  const out = {}
  const budget = Math.min(THINKING_BUDGET[level], Math.floor(maxTokens / 2))
  if (v >= 307 && budget >= 1024) out.thinking = { type: 'enabled', budget_tokens: budget }
  if (v === 405 && /opus/.test(String(model).toLowerCase())) out.output_config = { effort: { low: 'low', medium: 'medium' }[level] ?? 'high' }
  return out
}

async function anthropicChat(cfg, { system, messages, tools, signal }) {
  const client = new Anthropic({ apiKey: cfg.apiKey, baseURL: cfg.baseUrl || undefined, maxRetries: 2, ...(cfg.timeoutMs ? { timeout: cfg.timeoutMs } : {}) })
  const maxTokens = cfg.maxOutputTokens || 64000
  const params = {
    model: cfg.model,
    max_tokens: maxTokens,
    system: [{ type: 'text', text: system }],
    messages: toAnthropicMessages(messages, cfg.vision),
    // What this model takes (claudeThinking): an older Claude refuses adaptive thinking and an effort.
    ...claudeThinking(cfg.model, cfg.effort || 'high', maxTokens),
    cache_control: { type: 'ephemeral' },
  }
  if (tools?.length) {
    params.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }))
    params.tool_choice = { type: 'auto' }
  }
  let msg
  try {
    if (FALLBACK_MODELS.has(cfg.model)) {
      msg = await client.beta.messages
        .stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, { signal })
        .finalMessage()
    } else {
      msg = await client.messages.stream(params, { signal }).finalMessage()
    }
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new LlmError('Anthropic rejected the API key.', { status: 401 })
    if (err instanceof Anthropic.RateLimitError) {
      const h = err.headers
      const after = typeof h?.get === 'function' ? h.get('retry-after') : h?.['retry-after']
      throw new LlmError('Anthropic rate limit reached.', { status: 429, retryable: true, retryAfterMs: retryAfterMs(after) })
    }
    if (err instanceof Anthropic.BadRequestError) throw new LlmError(`Anthropic: ${err.message}`, { status: 400 })
    if (err instanceof Anthropic.APIError) throw new LlmError(`Anthropic ${err.status}: ${err.message}`, { status: err.status, retryable: (err.status ?? 500) >= 500 })
    throw err
  }
  if (msg.stop_reason === 'refusal') {
    const d = msg.stop_details
    throw new LlmError(`The model declined${d?.category ? ` (${d.category})` : ''}${d?.explanation ? `: ${d.explanation}` : ''}.`, { refusal: true })
  }
  const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n')
  const toolCalls = msg.content.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, args: b.input ?? {} }))
  return {
    text,
    toolCalls,
    stop: msg.stop_reason,
    cut: cutAtLimit(msg.stop_reason),
    raw: { anthropicContent: msg.content },
    usage: anthropicUsage(msg, cfg.model),
  }
}

/**
 * What a Claude answer used and cost: { input, output, cost }. Answered by the server's refusal fallback, the
 * top-level usage is the fallback's attempt alone; each attempt, the declined one too, is in usage.iterations, and
 * all of them are counted, each priced at its own model's rate (AUDIT-2026-11-30 M5). An attempt declined before it
 * wrote anything may not be billed for some kinds of refusal: counted all the same, so the limits err high, never low.
 * cost is null when any attempt's model is not in the price table. Exported for its tests.
 */
export function anthropicUsage(msg, model) {
  const u = msg?.usage ?? {}
  const tokens = (x) => ({ input: (x.input_tokens ?? 0) + (x.cache_read_input_tokens ?? 0) + (x.cache_creation_input_tokens ?? 0), output: x.output_tokens ?? 0 })
  const answered = msg?.model || model
  const attempts = Array.isArray(u.iterations) && u.iterations.some((x) => x?.type === 'fallback_message') ? u.iterations.filter((x) => x?.type === 'message' || x?.type === 'fallback_message') : null
  // Priced from the table at the model that answered (a refusal fallback may answer in another's place).
  if (!attempts) return { ...tokens(u), cost: anthropicCost(answered, u) }
  const sum = { input: 0, output: 0, cost: 0 }
  for (const x of attempts) {
    const t = tokens(x)
    sum.input += t.input
    sum.output += t.output
    const c = anthropicCost(x.model || (x.type === 'fallback_message' ? answered : model), x)
    sum.cost = sum.cost === null || c === null ? null : sum.cost + c
  }
  return sum
}

async function anthropicModels(cfg) {
  const client = new Anthropic({ apiKey: cfg.apiKey, baseURL: cfg.baseUrl || undefined })
  const out = []
  for await (const m of client.models.list()) out.push({ id: m.id, name: m.display_name ?? m.id, tools: true, vision: true, context: m.max_input_tokens ?? null })
  return out
}

// ---------------------------------------------------------------- public

/** What a call cost from its tokens and a price per million ({ input, output }); null with no price. */
export function costFromPrice(usage, price) {
  if (!price || !usage) return null
  return ((usage.input ?? 0) * price.input + (usage.output ?? 0) * price.output) / 1e6
}

/** cfg: { provider, apiKey, baseUrl, model, vision, effort, maxOutputTokens, price? } — price: what you said the model costs (settings.priceFor). */
export function createLlm(cfg) {
  const info = providerInfo(cfg.provider)
  const full = { ...cfg, baseUrl: (cfg.baseUrl || info.baseUrl || '').replace(/\/+$/, ''), model: cfg.model || info.defaultModel || '' }
  full.timeoutMs ??= info.local ? CALL_TIMEOUT_MS.local : CALL_TIMEOUT_MS.cloud
  if (!full.model) throw new LlmError(`No model chosen for ${info.label}.`)
  if (info.needsKey && !full.apiKey) throw new LlmError(`No API key for ${info.label}.`)
  if (!full.baseUrl) throw new LlmError(`No base URL for ${info.label}.`)
  const chatImpl = info.kind === 'anthropic' ? anthropicChat : openAiChat
  return {
    provider: cfg.provider,
    model: full.model,
    label: `${info.label} · ${full.model}`,
    vision: Boolean(full.vision),
    /**
     * One turn, retried on rate limits and server errors with backoff. req: { system, messages, tools, signal,
     * stopWaiting? } — stopWaiting: a signal that ends a wait to try again (a pause asked), failing with 'wait-stopped'.
     */
    async chat(req) {
      let delay = 2000
      let timedOut = 0
      for (let attempt = 0; ; attempt++) {
        try {
          // A model runner of this app's own answers only with the key it was started with (runnerKeys.js),
          // looked up each call: a runner started again has a new one. Sent to that address alone.
          const key = full.apiKey || runnerKeyFor(full.baseUrl)
          const r = await chatImpl(key ? { ...full, apiKey: key } : full, req)
          // A model on this computer costs nothing: $0, known, so the spend limit does not warn it could not apply.
          if (info.local && !isCloudModel(cfg.provider, cfg.model) && r.usage && r.usage.cost == null) r.usage.cost = 0
          // A provider that does not say: priced from what you said the model costs, so the limits apply to it too.
          if (r.usage && r.usage.cost == null && full.price) r.usage.cost = costFromPrice(r.usage, full.price)
          return r
        } catch (err) {
          if (req.signal?.aborted) throw err
          if (!isRetryable(err) || attempt >= 4) throw err
          // A call that ran out the app's own time limit (15 minutes, an hour on this computer) is tried once more,
          // not four times: five hours of waiting on a model that does not answer helps no one (AUDIT-2026-11-30 L1).
          if (err?.name === 'TimeoutError' && ++timedOut > 1) throw err
          // The provider's Retry-After when it gave one, else backing off; a cancel or a pause asked ends the wait.
          await waitToRetry(err.retryAfterMs ?? delay, { signal: req.signal, stopWaiting: req.stopWaiting })
          delay = Math.min(delay * 2, 30000)
        }
      }
    },
  }
}

/**
 * Whether a provider's model, at the address set for it, runs on this computer: what it reads then stays here. model:
 * its name, for Ollama's cloud models are asked for here and run elsewhere (providers.js isCloudModel).
 */
export function runsHere(settings, provider, model = '') {
  return (Boolean(PROVIDERS[provider]?.local) || isLocalUrl(settings.baseUrlFor?.(provider))) && !isCloudModel(provider, model)
}

/**
 * The fallback model as set up (settings.fallback, AUDIT F6): { llm } to use when the first model fails for good,
 * { refused } (what to log then) when one is set up but may not be used, or null for none. A model on this computer
 * keeps the part on it, and the consent to start the engine was given on those terms: a fallback in the cloud after
 * it would send the part away, so it is used only when the person allowed that as well (fallback.cloudOk).
 */
export function fallbackFor(settings) {
  const s = settings.get()
  const f = s.fallback
  if (!f?.enabled || !s.pipeline.useLlm || !PROVIDERS[f.provider] || f.provider === 'local') return null
  if (f.provider === s.llm.provider && (f.model || '') === (s.llm.model || '')) return null
  const info = PROVIDERS[f.provider]
  const label = `${info.label} · ${f.model || info.defaultModel || 'no model chosen'}`
  if (runsHere(settings, s.llm.provider, s.llm.model) && !runsHere(settings, f.provider, f.model) && f.cloudOk !== true) {
    return { refused: `The fallback model (${label}) was not used: the model runs on this computer, and the fallback would send this part to ${info.label}. Allow it in Settings → AI model → Fallback model.` }
  }
  try {
    return {
      llm: createLlm({ provider: f.provider, apiKey: settings.keyFor(f.provider), baseUrl: settings.baseUrlFor(f.provider), model: f.model, vision: f.vision, effort: s.llm.effort, maxOutputTokens: s.llm.maxOutputTokens, price: settings.priceFor?.(f.provider, f.model) ?? null }),
    }
  } catch (err) {
    return { refused: `The fallback model (${label}) could not be used: ${err.message}` }
  }
}

export async function listModels(cfg) {
  const info = providerInfo(cfg.provider)
  const full = { ...cfg, baseUrl: (cfg.baseUrl || info.baseUrl || '').replace(/\/+$/, '') }
  if (info.needsKey && !full.apiKey) throw new LlmError(`No API key for ${info.label}.`)
  // OpenRouter lists its models to anyone: with check, the key itself is asked about first.
  if (cfg.check && full.apiKey && /openrouter\.ai/.test(full.baseUrl)) {
    const res = await fetch(`${full.baseUrl}/key`, { headers: { Authorization: `Bearer ${full.apiKey}` }, signal: AbortSignal.timeout(20000) })
    if (!res.ok) throw new LlmError(`${res.status} checking the key: ${(await res.text()).slice(0, 200)}`, { status: res.status })
  }
  return info.kind === 'anthropic' ? anthropicModels(full) : openAiModels(full)
}

/** A one-tool round trip: does this model call tools at all? */
export async function testLlm(cfg) {
  const llm = createLlm(cfg)
  const r = await llm.chat({
    system: 'You are testing tool use. Call the tool exactly once.',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Call add with a=2 and b=3.' }] }],
    tools: [{ name: 'add', description: 'Add two numbers.', parameters: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } }, required: ['a', 'b'] } }],
  })
  const call = r.toolCalls[0]
  return { ok: Boolean(call && call.name === 'add'), toolCall: call ?? null, text: r.text.slice(0, 200), usage: r.usage, model: llm.model }
}
