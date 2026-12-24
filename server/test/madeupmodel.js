// SPDX-License-Identifier: AGPL-3.0-only
// A made-up AI model for the tests: a small server on this computer that
// answers as an OpenAI-compatible provider does, each request with the next
// turn of a script. No model is asked and nothing leaves the computer.
import http from 'node:http'

/** One call of the app's tools for a turn: call('banana', { tool, arguments }). */
export const call = (name, args) => ({ name, args })
/** One of the engine's tools. */
export const banana = (tool, args = {}) => call('banana', { tool, arguments: args })

/**
 * turns: (n, request) => { text?, calls?, usage? } or a list of them, the last again once they are used up; a promise is
 * waited for. usage: { prompt_tokens, completion_tokens }. Answers { url, seen (the requests' bodies), close() }.
 */
export async function madeUpModel(turns, { port = 0, usage = { prompt_tokens: 1000, completion_tokens: 100 } } = {}) {
  const seen = []
  const server = http.createServer((req, res) => {
    const parts = []
    req.on('data', (d) => parts.push(d))
    req.on('end', async () => {
      const json = (status, body) => (res.writeHead(status, { 'content-type': 'application/json' }), res.end(JSON.stringify(body)))
      if (!req.url.endsWith('/chat/completions')) return json(200, { data: [{ id: 'made-up' }] })
      const body = JSON.parse(Buffer.concat(parts).toString('utf8'))
      const n = seen.push(body) - 1
      const turn = await (typeof turns === 'function' ? turns(n, body) : turns[Math.min(n, turns.length - 1)])
      const tool_calls = (turn.calls ?? []).map((c, i) => ({ id: `call_${n}_${i}`, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args ?? {}) } }))
      json(200, { id: `made-up-${n}`, model: body.model, choices: [{ index: 0, finish_reason: tool_calls.length ? 'tool_calls' : 'stop', message: { role: 'assistant', content: turn.text ?? '', ...(tool_calls.length ? { tool_calls } : {}) } }], usage: turn.usage ?? usage })
    })
  })
  await new Promise((r) => server.listen(port, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${server.address().port}/v1`, seen, close: () => (server.closeAllConnections(), new Promise((r) => server.close(r))) }
}
