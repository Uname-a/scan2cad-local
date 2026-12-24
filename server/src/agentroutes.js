// SPDX-License-Identifier: AGPL-3.0-only
// The routes of the person's own AI agents (ownagents.js, ROADMAP D10):
//
//   GET  /api/agents                    the agents on this computer, each asked what it has
//   POST /api/agents/<id>/connect       this app's server put in it, at the person's click, then checked
//   POST /api/agents/<id>/disconnect    taken out again
//   POST /api/agents/<id>/check         the app's server started as the agent would start it
//   POST /api/agents/<id>/open          { job }: it opened in a terminal window with the request for that job in it
//   POST /api/agents/hello              { client }: an agent called for the first time in its session (scan2cad-mcp.mjs)

// waiting(id): the id of a job that waits for an agent, or it throws.

import { AGENTS, clientOf } from './ownagents.js'

const PATH = /^\/api\/agents(?:\/([\w-]+)(?:\/(connect|disconnect|check|open))?)?$/

export async function agentRoutes({ req, res, p, m, send, readJson, agents, waiting, broadcast }) {
  const mm = p.match(PATH)
  if (!mm) return false
  const [, id, what] = mm
  try {
    if (!id && m === 'GET') return send(res, 200, { agents: await agents.list() }), true
    if (id === 'hello' && !what && m === 'POST') {
      const who = clientOf((await readJson(req)).client)
      if (who?.id) {
        agents.heard(who.id)
        broadcast({ type: 'agents', id: who.id })
      }
      return send(res, 200, { ok: true }), true
    }
    if (AGENTS[id] && what && m === 'POST') return send(res, 200, await (what === 'open' ? agents.open(id, waiting((await readJson(req)).job)) : agents[what](id))), true
  } catch (err) {
    return send(res, err.status ?? 500, { error: err.message, code: err.code }), true
  }
  return false
}
