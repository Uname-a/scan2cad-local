// SPDX-License-Identifier: AGPL-3.0-only
// "Continue with ChatGPT" (ROADMAP D10, step 5): the app's own model route on
// the person's ChatGPT plan, by the way OpenAI documents for open-source apps
// that run on the person's computer (developers.openai.com/siwc,
// "token sharing", read 24 December 2026). OAuth with PKCE in their browser,
// under this app's own name and no other product's; the Responses API at its
// public address, and nothing that is not in those pages.
//
// SWITCHED OFF (AVAILABLE): not in the providers, no route, no button. It
// waits for OpenAI's answer whether the holders of a commercial licence may
// use it, and for a first real sign-in, which no test here makes. Tried
// against a stand-in for OpenAI's servers only (test/chatgptplan.test.js).
// Those pages do not say whether tools and pictures may be sent this way.
//
// The tokens are kept as the API keys are (settings.js): encrypted by the
// system's secure store where there is one, in a file only this user can
// read. They go to auth.openai.com and api.openai.com, never to the page, the
// log or an address line. Signing out revokes them, then deletes them.

import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { writeFileAtomic } from './atomic.js'
import { LlmError, retryAfterMs, transport } from './llm.js'

/** Whether the app offers it. */
export const AVAILABLE = false

const ISSUER = 'https://auth.openai.com'
const AUTHORIZE = `${ISSUER}/api/accounts/authorize`
const TOKEN = `${ISSUER}/api/accounts/oauth/token`
const DISCOVERY = `${ISSUER}/.well-known/openid-configuration`
const API = 'https://api.openai.com/v1'
/** The name a first sign-in registers under: an entrance, never kept nor used for anything else. */
const REGISTER = 'dynamic_agent_client'
const APP_NAME = 'Scan2CAD Local'
const PLAN_SCOPE = 'chatgpt.tokens.use.direct'
const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`
const CALLBACK = '/auth/callback'
/** How long a sign-in begun in the browser is waited for, ms. */
const SIGN_IN_MS = 10 * 60 * 1000
/** A token this near its end is renewed before it is used, ms. */
const EARLY_MS = 5 * 60 * 1000
/** The refusals after which a refresh token is no use: the person signs in again. */
const SPENT = new Set(['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused'])

const random = () => crypto.randomBytes(32).toString('base64url')
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** What a refusal of the plan's means for the person, by its code; the app never goes over to another way of paying by itself. */
const REFUSALS = {
  subscription_sharing_user_not_eligible: 'Your ChatGPT plan does not allow its use in other apps.',
  subscription_sharing_usage_limit_exceeded: 'Your ChatGPT plan’s limit is reached: see ChatGPT, Settings, Usage.',
  subscription_sharing_usage_unavailable: 'ChatGPT could not say what your plan has left: try again later.',
  subscription_sharing_user_unavailable: 'ChatGPT could not reach your account just now: try again later.',
  subscription_sharing_unsupported_capability: 'Your ChatGPT plan does not take this kind of request.',
}

/** A refusal as the app's own error: its code and HTTP status kept, and tried again only where OpenAI says to. */
export function planError(status, body, after = null) {
  const e = body?.error && typeof body.error === 'object' ? body.error : {}
  const code = typeof e.code === 'string' ? e.code : null
  const words = REFUSALS[code] ?? `ChatGPT answered ${status}${e.message || body?.detail ? `: ${String(e.message ?? body.detail).slice(0, 300)}` : ''}`
  return Object.assign(new LlmError(words, { status, retryable: status >= 500 && code !== null ? /_unavailable$/.test(code) : status >= 500, retryAfterMs: after }), { planCode: code, param: e.param ?? null })
}

/** An ID token's claims once its signature, issuer, audience, end and nonce hold; throws otherwise. keys: the issuer's published ones. */
export function checkIdToken(token, { keys, clientId, nonce, now = Date.now() }) {
  const bad = (why) => new Error(`ChatGPT's sign-in could not be trusted: ${why}`)
  const [h, p, sig, more] = String(token).split('.')
  if (!sig || more !== undefined) throw bad('its answer is not a token')
  const read = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
  const head = read(h)
  const claims = read(p)
  const jwk = keys.find((k) => k.kid === head.kid)
  if (!jwk || !['RS256', 'ES256'].includes(head.alg)) throw bad('it is signed by no key of OpenAI’s')
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' })
  if (key.asymmetricKeyType !== (head.alg === 'RS256' ? 'rsa' : 'ec')) throw bad('its key is of another kind')
  if (!crypto.verify('sha256', Buffer.from(`${h}.${p}`), head.alg === 'ES256' ? { key, dsaEncoding: 'ieee-p1363' } : key, Buffer.from(sig, 'base64url'))) throw bad('its signature does not hold')
  if (claims.iss !== ISSUER) throw bad('it comes from elsewhere')
  if (![claims.aud].flat().includes(clientId)) throw bad('it is meant for another app')
  if (!(claims.exp * 1000 > now)) throw bad('it has run out')
  if (!same(claims.nonce, nonce)) throw bad('it answers another sign-in')
  if (!claims.sub) throw bad('it names nobody')
  return claims
}

/** The app's messages as the Responses API takes them (llm.js toOpenAiMessages is the chat form). */
export function responsesInput(messages, vision) {
  const out = []
  const pictures = (images) => images.map((i) => ({ type: 'input_image', image_url: `data:${i.mime};base64,${i.data}` }))
  for (const m of messages) {
    if (m.role === 'user') {
      const content = m.content.flatMap((c) => (c.type === 'text' ? [{ type: 'input_text', text: c.text }] : c.type === 'image' && vision ? pictures([c]) : []))
      out.push({ role: 'user', content })
    } else if (m.role === 'assistant') {
      if (m.text || !m.toolCalls?.length) out.push({ role: 'assistant', content: [{ type: 'output_text', text: m.text || '(no answer)' }] })
      for (const c of m.toolCalls ?? []) out.push({ type: 'function_call', call_id: c.id, name: c.name, arguments: JSON.stringify(c.args ?? {}) })
    } else if (m.role === 'tool') {
      for (const r of m.results) out.push({ type: 'function_call_output', call_id: r.id, output: r.content })
      if (vision && m.images?.length) out.push({ role: 'user', content: [{ type: 'input_text', text: 'Pictures returned by the tool calls above:' }, ...pictures(m.images)] })
    }
  }
  return out
}

/** A finished stream's answer in the form llm.js chat gives. One that ends without response.completed is a failure. */
export function readStream(text) {
  let done = null
  for (const block of text.replace(/\r\n/g, '\n').split('\n\n')) {
    const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n')
    if (!data || data === '[DONE]') continue
    let e
    try {
      e = JSON.parse(data)
    } catch {
      continue
    }
    if (e.type === 'response.completed') done = e.response
    else if (e.type === 'response.failed' || e.type === 'error') {
      const error = e.response?.error ?? e.error ?? e
      throw planError(error.code === 'subscription_sharing_usage_limit_exceeded' ? 429 : 503, { error })
    } else if (e.type === 'response.incomplete') done = { ...e.response, cut: true }
  }
  if (!done) throw new LlmError('ChatGPT’s answer broke off.', { retryable: true })
  const items = done.output ?? []
  const calls = items.filter((i) => i.type === 'function_call')
  const args = (s) => {
    try {
      return JSON.parse(s || '{}')
    } catch {
      return { __unparsed: String(s) }
    }
  }
  return {
    text: items.filter((i) => i.type === 'message').flatMap((i) => i.content ?? []).map((c) => c.text ?? '').join(''),
    toolCalls: calls.map((c) => ({ id: c.call_id, name: c.name, args: args(c.arguments) })),
    stop: done.cut ? 'length' : calls.length ? 'tool_calls' : 'stop',
    cut: done.cut === true,
    // On the plan: no price is known, and none is shown as nothing paid.
    usage: { input: done.usage?.input_tokens ?? 0, output: done.usage?.output_tokens ?? 0, cost: null, onPlan: true },
  }
}

export class ChatGptPlan {
  #attempt = null
  #renewing = null

  /** ask: fetch, or a stand-in. vault: as settings.js has it, or null. */
  constructor({ dir, vault = null, ask = fetch, now = () => Date.now(), log = () => {} }) {
    Object.assign(this, { file: path.join(dir, 'chatgpt.json'), vault, ask, now, log })
    this.kept = this.#read()
  }

  #read() {
    try {
      const v = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      return v.enc ? (this.vault ? JSON.parse(this.vault.decrypt(v.enc)) : { locked: true }) : v
    } catch (err) {
      return err.code === 'ENOENT' ? {} : { locked: true }
    }
  }

  #save(next) {
    this.kept = next
    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 })
    const text = JSON.stringify(next)
    writeFileAtomic(this.file, this.vault ? JSON.stringify({ enc: this.vault.encrypt(text) }) : text, { mode: 0o600 })
  }

  /** What the page may know: signed in, as whom, and whether the plan may be used. No token. */
  view() {
    const k = this.kept
    return { signedIn: Boolean(k.refresh), email: k.refresh ? (k.email ?? null) : null, plan: Boolean(k.refresh) && k.scopes?.includes(PLAN_SCOPE) === true, locked: k.locked === true, waiting: Boolean(this.#attempt) }
  }

  async #form(url, fields) {
    const res = await this.ask(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString(), redirect: 'error', signal: AbortSignal.timeout(30000) })
    const text = await res.text()
    let body = null
    try {
      body = JSON.parse(text)
    } catch {
      /* an empty answer, or not JSON */
    }
    return { ok: res.ok, status: res.status, body, code: typeof body?.error === 'string' ? body.error : (body?.error?.code ?? null) }
  }

  async #discovery() {
    const v = await (await this.ask(DISCOVERY, { redirect: 'error', signal: AbortSignal.timeout(30000) })).json()
    for (const k of ['jwks_uri', 'revocation_endpoint']) if (new URL(v[k]).origin !== ISSUER) throw new Error('OpenAI’s sign-in addresses are not its own')
    return v
  }

  /**
   * A sign-in begun, at the person's press: a listener on this computer, then { url, done }: the page to open in their
   * browser, and what comes of it. A second one ends the first.
   */
  async begin() {
    this.cancel()
    const state = random()
    const nonce = random()
    const verifier = random()
    // This computer's name for OpenAI, made once and telling nothing of the person.
    const host = this.kept.host ?? `urn:uuid:${crypto.randomUUID()}`
    const known = this.kept.clientId ?? null
    if (!this.kept.host) this.#save({ ...(this.kept.locked ? {} : this.kept), host })
    let settle
    const done = new Promise((resolve, reject) => (settle = { resolve, reject }))
    done.catch(() => {})
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1')
      const say = (code, text) => res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', connection: 'close' }).end(text)
      if (req.method !== 'GET' || u.pathname !== CALLBACK) return say(404, 'Not here')
      // Another page's guess at an answer: not taken, and the real one still waited for.
      if (!same(u.searchParams.get('state'), state)) return say(400, 'This is not the sign-in Scan2CAD Local waits for.')
      say(200, u.searchParams.get('error') ? 'Not signed in. You can close this page.' : 'You can close this page and go back to Scan2CAD Local.')
      this.#end(attempt)
      this.#taken(u.searchParams, { nonce, verifier, redirect, known, host }).then(settle.resolve, settle.reject)
    })
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
    const redirect = `http://127.0.0.1:${server.address().port}${CALLBACK}`
    const attempt = { server, settle, timer: setTimeout(() => this.cancel('Nobody signed in within ten minutes.'), SIGN_IN_MS) }
    attempt.timer.unref()
    this.#attempt = attempt
    const q = new URLSearchParams({
      client_id: known ?? REGISTER,
      ...(known ? {} : { agent_name_hint: APP_NAME }),
      ext_agent_host_id: host,
      response_type: 'code',
      redirect_uri: redirect,
      scope: SCOPES,
      resource: API,
      state,
      nonce,
      code_challenge_method: 'S256',
      code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
    })
    return { url: `${AUTHORIZE}?${q}`, done }
  }

  #end(attempt) {
    clearTimeout(attempt.timer)
    attempt.server.close()
    if (this.#attempt === attempt) this.#attempt = null
  }

  /** A sign-in under way given up. */
  cancel(why = 'The sign-in was given up.') {
    const a = this.#attempt
    if (!a) return
    this.#end(a)
    a.server.closeAllConnections()
    a.settle.reject(new Error(why))
  }

  async #taken(answer, { nonce, verifier, redirect, known, host }) {
    if (answer.get('error')) throw new Error(answer.get('error') === 'access_denied' ? 'You did not allow it in ChatGPT.' : `ChatGPT refused the sign-in: ${answer.get('error').slice(0, 100)}`)
    const given = answer.get('client_id')
    if (known && given && given !== known) throw new Error('ChatGPT answered for another registration of this app.')
    const clientId = known ?? given
    if (!clientId || clientId === REGISTER || !answer.get('code')) throw new Error('ChatGPT did not finish the registration.')
    const r = await this.#form(TOKEN, { grant_type: 'authorization_code', client_id: clientId, code: answer.get('code'), code_verifier: verifier, redirect_uri: redirect, resource: API })
    if (!r.ok || !r.body?.id_token) throw new Error(`ChatGPT gave no tokens (${r.code ?? r.status}).`)
    const { keys } = await (await this.ask((await this.#discovery()).jwks_uri, { redirect: 'error', signal: AbortSignal.timeout(30000) })).json()
    const who = checkIdToken(r.body.id_token, { keys, clientId, nonce, now: this.now() })
    if (known && this.kept.sub && who.sub !== this.kept.sub) throw new Error('That is another ChatGPT account than the one signed in before: sign out first.')
    this.#save({ host, clientId, sub: who.sub, email: who.email ?? null, ...this.#tokens(r.body) })
    this.log(`Signed in with ChatGPT${this.view().plan ? '' : ', without the use of its plan'}`)
    return this.view()
  }

  #tokens(b, before = {}) {
    return { access: b.access_token, refresh: b.refresh_token ?? before.refresh ?? null, until: this.now() + (Number(b.expires_in) || 3600) * 1000, scopes: b.scope ? String(b.scope).split(' ') : (before.scopes ?? []) }
  }

  /** A token that holds, renewed where it is near its end; one renewal at a time, as each makes the last one's token void. */
  async token() {
    if (!this.kept.refresh) throw new LlmError('Nobody is signed in with ChatGPT.', { status: 401 })
    if (!this.view().plan) throw new LlmError('The sign-in with ChatGPT does not allow the use of its plan: sign in again and allow it.', { status: 403 })
    if (this.kept.access && this.kept.until - this.now() > EARLY_MS) return this.kept.access
    this.#renewing ??= this.#renew().finally(() => (this.#renewing = null))
    return this.#renewing
  }

  async #renew() {
    const { clientId, refresh } = this.kept
    const r = await this.#form(TOKEN, { grant_type: 'refresh_token', client_id: clientId, refresh_token: refresh, resource: API })
    if (r.ok && r.body?.access_token) {
      this.#save({ ...this.kept, ...this.#tokens(r.body, this.kept) })
      return this.kept.access
    }
    if (SPENT.has(r.code)) {
      this.#forget()
      throw new LlmError('The sign-in with ChatGPT has ended: sign in again.', { status: 401 })
    }
    throw new LlmError(`ChatGPT did not renew the sign-in (${r.code ?? r.status}).`, { status: r.status, retryable: r.status >= 500 })
  }

  /** The tokens gone; the registration and this computer's name stay, for the next sign-in. */
  #forget() {
    const { host, clientId, sub } = this.kept
    this.#save({ host, clientId, sub })
  }

  /** Signed out: the tokens revoked at OpenAI, then deleted here. revoked false: not confirmed there, deleted here all the same. */
  async signOut() {
    this.cancel()
    await this.#renewing?.catch(() => {})
    const { refresh, clientId } = this.kept
    let revoked = false
    if (refresh) {
      for (let i = 0; i < 2 && !revoked; i++) {
        try {
          revoked = (await this.#form((await this.#discovery()).revocation_endpoint, { token: refresh, token_type_hint: 'refresh_token', client_id: clientId })).ok
        } catch {
          /* tried once more, then said */
        }
      }
    }
    const { host } = this.kept
    // Another account may sign in next: only this computer's name stays.
    this.#save(host ? { host } : {})
    this.log(`Signed out of ChatGPT${refresh && !revoked ? ': not confirmed by OpenAI' : ''}`)
    return { revoked: revoked || !refresh }
  }

  /** The models this account may use: [{ id, name }]. */
  async models() {
    const res = await this.ask(`${API}/models`, { headers: { authorization: `Bearer ${await this.token()}` }, redirect: 'error', signal: AbortSignal.timeout(30000) })
    const body = await res.json().catch(() => null)
    if (!res.ok) throw planError(res.status, body)
    return (body?.models ?? []).filter((m) => m.visibility === 'list').map((m) => ({ id: m.slug, name: m.display_name ?? m.slug }))
  }

  /** One turn, in and out as llm.js chat has it. */
  async chat({ model, vision = true, system, messages, tools = [], signal }) {
    const body = {
      model,
      instructions: system,
      input: responsesInput(messages, vision),
      ...(tools.length ? { tools: tools.map((x) => ({ type: 'function', name: x.name, description: x.description, parameters: x.parameters, strict: false })) } : {}),
      store: false,
      stream: true,
    }
    const res = await transport.post(`${API}/responses`, { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await this.token()}` }, body: JSON.stringify(body), signal })
    const text = await res.text()
    if (!res.ok) {
      let answer = null
      try {
        answer = JSON.parse(text)
      } catch {
        /* said by its status */
      }
      throw planError(res.status, answer, retryAfterMs(res.headers.get('retry-after')))
    }
    return readStream(text)
  }
}
