// SPDX-License-Identifier: AGPL-3.0-only
// "Continue with ChatGPT" (chatgptplan.js, ROADMAP D10 step 5), switched off:
// the sign-in, the tokens' keeping, renewal and end, the refusals and a turn,
// against a stand-in for OpenAI's servers. Nothing here reaches the net.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AVAILABLE, ChatGptPlan, planError, readStream, responsesInput } from '../src/chatgptplan.js'
import { transport } from '../src/llm.js'
import { PROVIDERS } from '../src/providers.js'

const vault = { kind: 'test', encrypt: (s) => Buffer.from(s).reverse().toString('base64'), decrypt: (s) => Buffer.from(s, 'base64').reverse().toString() }

/** OpenAI's servers as the documentation has them: what is asked is written down in asked. */
function openai() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' }
  const o = { asked: [], claims: {}, scope: 'openid email offline_access resource.invoke chatgpt.tokens.use.direct', refuse: null, n: 0, revoke: 200, nonce: null }
  o.idToken = (claims) => {
    const b = (v) => Buffer.from(JSON.stringify(v)).toString('base64url')
    const body = `${b({ alg: 'RS256', kid: 'k1' })}.${b(claims)}`
    return `${body}.${crypto.sign('sha256', Buffer.from(body), privateKey).toString('base64url')}`
  }
  const answer = (status, body) => new Response(body === null ? null : JSON.stringify(body), { status })
  o.ask = async (url, opts = {}) => {
    const fields = opts.body ? Object.fromEntries(new URLSearchParams(opts.body)) : null
    o.asked.push({ url: String(url), fields, headers: opts.headers })
    if (String(url).endsWith('/openid-configuration')) return answer(200, { jwks_uri: 'https://auth.openai.com/keys', revocation_endpoint: 'https://auth.openai.com/revoke' })
    if (String(url).endsWith('/keys')) return answer(200, { keys: [jwk] })
    if (String(url).endsWith('/revoke')) return answer(o.revoke, null)
    if (String(url).endsWith('/models')) return answer(200, { models: [{ slug: 'm-1', display_name: 'Model One', visibility: 'list' }, { slug: 'm-2', visibility: 'hide' }] })
    if (o.refuse) return answer(400, { error: o.refuse })
    o.n++
    const now = Math.floor(Date.now() / 1000)
    return answer(200, { access_token: `access-${o.n}`, refresh_token: `refresh-${o.n}`, expires_in: 3600, scope: o.scope, id_token: o.idToken({ iss: 'https://auth.openai.com', aud: 'oaiapp_1', exp: now + 600, nonce: o.nonce, sub: 'user-1', email: 'someone@example.com', ...o.claims }) })
  }
  return o
}
const made = (o, more = {}) => {
  const dir = more.dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 's2c-gpt-'))
  const log = []
  return { dir, log, plan: new ChatGptPlan({ dir, vault, ask: o.ask, log: (m) => log.push(m), ...more }) }
}
/** The person's browser: the page opened, allowed, and sent back. */
async function allow(o, begun, more = {}) {
  const q = new URL(begun.url).searchParams
  o.nonce = q.get('nonce')
  const back = new URL(q.get('redirect_uri'))
  for (const [k, v] of Object.entries({ code: 'the-code', state: q.get('state'), client_id: 'oaiapp_1', ...more })) if (v !== null) back.searchParams.set(k, v)
  return (await fetch(back)).status
}

test('switched off: in no list of providers, and no other file starts it', () => {
  assert.equal(AVAILABLE, false)
  assert.ok(!Object.keys(PROVIDERS).some((id) => /chatgpt/i.test(id)))
  const src = path.join(import.meta.dirname, '..', 'src')
  const uses = fs.readdirSync(src).filter((f) => f.endsWith('.js') && f !== 'chatgptplan.js' && fs.readFileSync(path.join(src, f), 'utf8').includes('chatgptplan'))
  assert.deepEqual(uses, [])
})

test('signed in under the app\'s own name, with PKCE, the tokens kept encrypted and told to nobody', async () => {
  const o = openai()
  const { dir, log, plan } = made(o)
  const begun = await plan.begin()
  const u = new URL(begun.url)
  assert.equal(u.origin + u.pathname, 'https://auth.openai.com/api/accounts/authorize')
  assert.deepEqual(['client_id', 'agent_name_hint', 'code_challenge_method'].map((k) => u.searchParams.get(k)), ['dynamic_agent_client', 'Scan2CAD Local', 'S256'])
  assert.match(u.searchParams.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/)
  assert.match(u.searchParams.get('ext_agent_host_id'), /^urn:uuid:/)
  // A guess at the answer is not taken, and does not end the sign-in.
  assert.equal(await allow(o, begun, { state: 'a-guess' }), 400)
  assert.equal(await allow(o, begun), 200)
  assert.deepEqual(await begun.done, { signedIn: true, email: 'someone@example.com', plan: true, locked: false, waiting: false })
  const code = o.asked.find((a) => a.fields?.grant_type === 'authorization_code').fields
  assert.equal(code.client_id, 'oaiapp_1')
  assert.equal(crypto.createHash('sha256').update(code.code_verifier).digest('base64url'), u.searchParams.get('code_challenge'))
  const file = fs.readFileSync(path.join(dir, 'chatgpt.json'), 'utf8')
  assert.doesNotMatch(file + log.join() + JSON.stringify(plan.view()), /access-|refresh-/)
  assert.deepEqual(await plan.models(), [{ id: 'm-1', name: 'Model One' }])
  // Read again at the next start; without the secure store it is locked, not lost.
  assert.equal(made(o, { dir }).plan.view().signedIn, true)
  assert.equal(made(o, { dir, vault: null }).plan.view().locked, true)
})

test('not taken: refused by the person, a token for another app, from another sign-in, run out, or another account', async () => {
  const o = openai()
  const { plan } = made(o)
  const fails = async (more, claims, why) => {
    o.claims = claims
    const begun = await plan.begin()
    await allow(o, begun, more)
    await assert.rejects(begun.done, why)
    assert.equal(plan.view().signedIn, false)
  }
  await fails({ error: 'access_denied', code: null }, {}, /did not allow/)
  await fails({ client_id: null }, {}, /did not finish the registration/)
  await fails({}, { aud: 'oaiapp_2' }, /another app/)
  await fails({}, { nonce: 'other' }, /another sign-in/)
  await fails({}, { exp: 1 }, /run out/)
  await fails({}, { iss: 'https://auth.example' }, /elsewhere/)
  o.claims = {}
  const first = await plan.begin()
  await plan.begin().then((b) => allow(o, b).then(() => b.done))
  await assert.rejects(first.done, /given up/)
  o.claims = { sub: 'user-2' }
  const other = await plan.begin()
  assert.equal(new URL(other.url).searchParams.get('client_id'), 'oaiapp_1')
  await allow(o, other)
  await assert.rejects(other.done, /another ChatGPT account/)
  assert.equal(plan.view().email, 'someone@example.com')
})

test('renewed once for all who ask, its new refresh token kept; one that is spent signs out, a hitch does not; the plan not allowed is said', async () => {
  const o = openai()
  let now = Date.now()
  const { plan } = made(o, { now: () => now })
  const begun = await plan.begin()
  await allow(o, begun)
  await begun.done
  assert.equal(await plan.token(), 'access-1')
  now += 3600 * 1000
  assert.deepEqual(await Promise.all([plan.token(), plan.token()]), ['access-2', 'access-2'])
  now += 3600 * 1000
  assert.equal(await plan.token(), 'access-3')
  assert.deepEqual(o.asked.filter((a) => a.fields?.grant_type === 'refresh_token').map((a) => a.fields.refresh_token), ['refresh-1', 'refresh-2'])
  now += 3600 * 1000
  o.refuse = 'temporarily_unavailable'
  await assert.rejects(plan.token(), /did not renew/)
  assert.equal(plan.view().signedIn, true)
  o.refuse = 'refresh_token_reused'
  await assert.rejects(plan.token(), /sign in again/)
  assert.equal(plan.view().signedIn, false)
  o.refuse = null
  o.scope = 'openid email offline_access'
  o.claims = { exp: now / 1000 + 600 }
  const again = await plan.begin()
  await allow(o, again)
  assert.equal((await again.done).plan, false)
  await assert.rejects(plan.token(), /does not allow the use of its plan/)
})

test('signed out: revoked, then deleted; not confirmed, deleted all the same and said', async () => {
  for (const [status, revoked] of [[200, true], [503, false]]) {
    const o = openai()
    o.revoke = status
    const { dir, plan } = made(o, { vault: null })
    const begun = await plan.begin()
    await allow(o, begun)
    await begun.done
    assert.deepEqual(await plan.signOut(), { revoked })
    assert.equal(o.asked.find((a) => a.url.endsWith('/revoke')).fields.token, 'refresh-1')
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'chatgpt.json'), 'utf8'))), ['host'])
  }
})

test('a turn: the messages and tools in the Responses form, nothing stored there, its answer as the app\'s models give it', async (t) => {
  const o = openai()
  const { plan } = made(o)
  const begun = await plan.begin()
  await allow(o, begun)
  await begun.done
  const sent = []
  const stream = (events) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('')
  const done = { type: 'response.completed', response: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Hm.' }] }, { type: 'function_call', call_id: 'c2', name: 'banana', arguments: '{"tool":"x"}' }], usage: { input_tokens: 10, output_tokens: 4 } } }
  t.mock.method(transport, 'post', async (url, opts) => (sent.push({ url, ...opts, body: JSON.parse(opts.body) }), new Response(stream([{ type: 'response.output_text.delta', delta: 'Hm.' }, done]))))
  const messages = [{ role: 'user', content: [{ type: 'text', text: 'Go' }] }, { role: 'assistant', text: '', toolCalls: [{ id: 'c1', name: 'banana', args: { tool: 'y' } }] }, { role: 'tool', results: [{ id: 'c1', content: 'ok' }], images: [{ mime: 'image/png', data: 'AA' }] }]
  const r = await plan.chat({ model: 'm-1', system: 'S', messages, tools: [{ name: 'banana', description: 'd', parameters: { type: 'object' } }] })
  assert.equal(sent[0].url, 'https://api.openai.com/v1/responses')
  assert.deepEqual([sent[0].body.store, sent[0].body.stream, sent[0].body.instructions], [false, true, 'S'])
  assert.deepEqual(sent[0].body.input.map((i) => i.type ?? i.role), ['user', 'function_call', 'function_call_output', 'user'])
  assert.deepEqual([r.text, r.toolCalls, r.usage.cost], ['Hm.', [{ id: 'c2', name: 'banana', args: { tool: 'x' } }], null])
  assert.equal(responsesInput(messages, false).length, 3, 'no pictures for a model that reads none')
  assert.throws(() => readStream(stream([{ type: 'response.output_text.delta', delta: 'H' }])), /broke off/)
  assert.throws(() => readStream(stream([{ type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } } }])), (err) => /limit is reached/.test(err.message) && !err.retryable)
})

test('a refusal in plain words, tried again only where it may help', () => {
  const e = (status, code) => planError(status, { error: { code } })
  assert.equal(e(403, 'subscription_sharing_user_not_eligible').retryable, false)
  assert.equal(e(429, 'subscription_sharing_usage_limit_exceeded').retryable, false)
  assert.equal(e(503, 'subscription_sharing_usage_unavailable').retryable, true)
  assert.match(planError(403, { detail: 'not in your region' }).message, /not in your region/)
})
