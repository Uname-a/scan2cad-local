// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// One chat-with-tools interface over every provider. Messages are kept in a
// neutral form and converted per request:
//   { role: 'user', content: [{ type: 'text', text } | { type: 'image', mime, data }] }
//   { role: 'assistant', text, toolCalls: [{ id, name, args }], raw? }
//   { role: 'tool', results: [{ id, name, content, isError }], images: [{ mime, data }] }
// The history is append-only (never edited), so provider-side prompt caches
// and Claude's preserved thinking stay valid across the loop.

import Anthropic from '@anthropic-ai/sdk'
import { providerInfo } from './providers.js'

export class LlmError extends Error {
  constructor(message, { status, retryable = false, provider } = {}) {
    super(message)
    this.status = status
    this.retryable = retryable
    this.provider = provider
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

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
      const msg = { role: 'assistant', content: m.text || null }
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

async function openAiChat(cfg, { system, messages, tools, signal }) {
  const isOpenRouter = /openrouter\.ai/.test(cfg.baseUrl)
  const body = {
    model: cfg.model,
    messages: toOpenAiMessages(system, messages, cfg.vision),
    max_tokens: cfg.maxOutputTokens || 16000,
  }
  if (tools?.length) {
    body.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }))
    body.tool_choice = 'auto'
  }
  if (isOpenRouter) body.usage = { include: true }
  const headers = { 'Content-Type': 'application/json' }
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`
  if (isOpenRouter) headers['X-Title'] = 'scanlocal'
  const res = await fetch(`${cfg.baseUrl}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body), signal })
  const raw = await res.text()
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    throw new LlmError(`${res.status} from ${cfg.baseUrl}: ${raw.slice(0, 300)}`, { status: res.status, retryable: res.status >= 500 || res.status === 429 })
  }
  if (!res.ok || data.error) {
    const msg = data.error?.message || data.error || raw.slice(0, 300)
    throw new LlmError(`${res.status}: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`, {
      status: res.status,
      retryable: res.status >= 500 || res.status === 429 || res.status === 408,
    })
  }
  const choice = data.choices?.[0]
  if (!choice) throw new LlmError('The provider answered with no choices.', { retryable: true })
  const m = choice.message ?? {}
  const toolCalls = (m.tool_calls ?? []).map((t, i) => ({
    id: t.id || `call_${Date.now()}_${i}`,
    name: t.function?.name,
    args: safeParse(t.function?.arguments),
  }))
  return {
    text: typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.map((c) => c.text ?? '').join('') : '',
    toolCalls,
    stop: choice.finish_reason,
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
      price: m.pricing ? { input: Number(m.pricing.prompt) * 1e6, output: Number(m.pricing.completion) * 1e6 } : null,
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
      // The response's own blocks, thinking and fallback blocks included, go back unchanged.
      if (m.raw?.anthropicContent) out.push({ role: 'assistant', content: m.raw.anthropicContent })
      else {
        const content = []
        if (m.text) content.push({ type: 'text', text: m.text })
        for (const t of m.toolCalls ?? []) content.push({ type: 'tool_use', id: t.id, name: t.name, input: t.args ?? {} })
        out.push({ role: 'assistant', content })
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

/** Server-side refusal fallbacks exist for these; the request opts in. */
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5'])

async function anthropicChat(cfg, { system, messages, tools, signal }) {
  const client = new Anthropic({ apiKey: cfg.apiKey, baseURL: cfg.baseUrl || undefined, maxRetries: 2 })
  const params = {
    model: cfg.model,
    max_tokens: cfg.maxOutputTokens || 64000,
    system: [{ type: 'text', text: system }],
    messages: toAnthropicMessages(messages, cfg.vision),
    thinking: { type: 'adaptive' },
    output_config: { effort: cfg.effort || 'high' },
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
    if (err instanceof Anthropic.RateLimitError) throw new LlmError('Anthropic rate limit reached.', { status: 429, retryable: true })
    if (err instanceof Anthropic.BadRequestError) throw new LlmError(`Anthropic: ${err.message}`, { status: 400 })
    if (err instanceof Anthropic.APIError) throw new LlmError(`Anthropic ${err.status}: ${err.message}`, { status: err.status, retryable: (err.status ?? 500) >= 500 })
    throw err
  }
  if (msg.stop_reason === 'refusal') {
    const d = msg.stop_details
    throw new LlmError(`The model declined${d?.category ? ` (${d.category})` : ''}${d?.explanation ? `: ${d.explanation}` : ''}.`)
  }
  const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n')
  const toolCalls = msg.content.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, args: b.input ?? {} }))
  return {
    text,
    toolCalls,
    stop: msg.stop_reason,
    raw: { anthropicContent: msg.content },
    usage: {
      input: (msg.usage?.input_tokens ?? 0) + (msg.usage?.cache_read_input_tokens ?? 0) + (msg.usage?.cache_creation_input_tokens ?? 0),
      output: msg.usage?.output_tokens ?? 0,
      cost: null,
    },
  }
}

async function anthropicModels(cfg) {
  const client = new Anthropic({ apiKey: cfg.apiKey, baseURL: cfg.baseUrl || undefined })
  const out = []
  for await (const m of client.models.list()) out.push({ id: m.id, name: m.display_name ?? m.id, tools: true, vision: true, context: m.max_input_tokens ?? null })
  return out
}

// ---------------------------------------------------------------- public

/** cfg: { provider, apiKey, baseUrl, model, vision, effort, maxOutputTokens } */
export function createLlm(cfg) {
  const info = providerInfo(cfg.provider)
  const full = { ...cfg, baseUrl: (cfg.baseUrl || info.baseUrl || '').replace(/\/+$/, ''), model: cfg.model || info.defaultModel || '' }
  if (!full.model) throw new LlmError(`No model chosen for ${info.label}.`)
  if (info.needsKey && !full.apiKey) throw new LlmError(`No API key for ${info.label}.`)
  if (!full.baseUrl) throw new LlmError(`No base URL for ${info.label}.`)
  const chatImpl = info.kind === 'anthropic' ? anthropicChat : openAiChat
  return {
    provider: cfg.provider,
    model: full.model,
    label: `${info.label} · ${full.model}`,
    vision: Boolean(full.vision),
    /** One turn, retried on rate limits and server errors with backoff. */
    async chat(req) {
      let delay = 2000
      for (let attempt = 0; ; attempt++) {
        try {
          return await chatImpl(full, req)
        } catch (err) {
          if (req.signal?.aborted) throw err
          const retry = err instanceof LlmError ? err.retryable : err?.name === 'TypeError' // fetch network errors
          if (!retry || attempt >= 4) throw err
          await sleep(delay)
          delay = Math.min(delay * 2, 30000)
        }
      }
    },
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
