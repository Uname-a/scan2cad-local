// SPDX-License-Identifier: AGPL-3.0-only
// The AI apps the person already has (server ownagents.js, ROADMAP D10), as
// Settings and the first-run window list them: found or not, connected or
// not, a Connect button that says beforehand what it runs, "Ready" once this
// app's server was started as the agent starts it and answered, and
// Disconnect. Nothing is asked of the agents before the list is shown, and
// nothing in them changed but by a press.

import { dateText } from './format.js'
import { t } from './i18n.js'

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** What a row says of its agent, how it is meant (ok, warn or nothing), and the buttons it has. Pure, so the tests read it. */
export function rowSays(a) {
  const name = a.name
  if (!a.found) return { text: t('Not found on this computer.'), acts: ['get'] }
  if (a.byHand) return { text: t('Found, but installed in a way this app cannot run: paste the command below in a terminal.'), cls: 'warn', acts: ['copy'] }
  if (a.entry === 'unknown') return { text: t('{name} could not be asked: {why}', { name, why: a.why ?? '?' }), cls: 'warn', acts: ['again'] }
  if (a.entry === 'other') return { text: t('It has another server called scan2cad, which is not this app’s ({at}). Take that one out there first.', { at: a.at ?? '?' }), cls: 'warn', acts: ['again'] }
  if (a.entry === 'no') return { text: t('Found, not connected.'), acts: ['connect'] }
  const off = a.id === 'claude-desktop' ? [] : ['disconnect']
  if (a.entry === 'old') return { text: t('Connected to another install of Scan2CAD Local ({at}).', { at: a.at ?? '?' }), cls: 'warn', acts: ['connect', ...off] }
  if (a.needs === 'server') return { text: t('Connected, but this app’s own part of it did not start: {why}. Install Scan2CAD Local again, then connect again.', { why: a.why ?? '?' }), cls: 'warn', acts: ['again', ...off] }
  if (a.needs === 'sign-in') return { text: t('Connected, but nobody is signed in to {name}: open it, sign in there, then check again.', { name }), cls: 'warn', acts: ['again', ...off] }
  if (a.needs === 'consent') return { text: t('Connected. It is ready once you have agreed to the engine’s note, on this app’s first page.'), acts: ['again', ...off] }
  if (!a.ready) return { text: t('Connected. Checking…'), acts: off }
  return { text: a.lastSeen ? t('Ready. It last called on {when}.', { when: dateText(a.lastSeen) }) : t('Ready.'), cls: 'ok', acts: ['again', ...off] }
}

/** Whether one of them can be modelled with now. */
export const anyReady = (rows) => rows.some((a) => a.found && a.entry === 'yes')

const LABELS = { connect: () => t('Connect'), disconnect: () => t('Disconnect'), again: () => t('Check again') }

function rowHtml(a, busy) {
  const s = rowSays(a)
  const acts = s.acts.map((k) =>
    k === 'get'
      ? `<a class="btn" href="${esc(a.download)}" target="_blank" rel="noopener">${esc(t('Get {name}', { name: a.name }))}</a>`
      : k === 'copy'
        ? ''
        : k === 'connect' && a.id === 'claude-desktop' && !window.scan2cad?.addToClaude
          ? `<a class="btn" href="/api/mcp/bundle" download="Scan2CAD-Local.mcpb">${esc(t('Get the extension, to open there'))}</a>`
          : `<button type="button" data-act="${k}"${k === 'connect' ? ' class="primary"' : ' class="ghost"'}${busy ? ' disabled' : ''} aria-label="${esc(`${LABELS[k]()}: ${a.name}`)}">${esc(LABELS[k]())}</button>`,
  )
  // What Connect does, said before it is pressed.
  const will = s.acts.includes('connect') || a.byHand
    ? a.id === 'claude-desktop'
      ? `<span class="dim small">${esc(t('Connect opens this app’s extension in Claude Desktop, which asks you whether to install it.'))}</span>`
      : `<span class="dim small">${esc(a.byHand ? t('The command:') : t('Connect runs {name}’s own command, after a copy of its settings is kept beside them:', { name: a.name }))} <code data-i18n-skip>${esc(a.command)}</code></span>`
    : ''
  const more =
    a.id === 'claude-desktop' && ['yes', 'old'].includes(a.entry)
      ? `<span class="dim small">${esc(t('To take it out: in Claude Desktop, Settings → Extensions.'))}</span>`
      : a.copy
        ? `<span class="dim small">${esc(t('Its settings from before are kept at {file}.', { file: a.copy }))}</span>`
        : ''
  return `<li data-agent="${esc(a.id)}"><span class="own-name"><b data-i18n-skip>${esc(a.name)}</b> <span class="small ${s.cls === 'ok' ? 'ok-text' : s.cls === 'warn' ? 'warn-text' : 'dim'}">${esc(s.text)}</span></span><span class="own-acts">${acts.join('')}</span>${will}${more}<span class="own-said small bad-text" role="status">${esc(a.said ?? '')}</span></li>`
}

/**
 * The list kept in box, a <ul>. api(path, opts): the page's. onRows(rows): told each time they are read. Answers
 * { load(): asked of the agents now, rows() }.
 */
export function agentList(box, { api, onRows = () => {} }) {
  let rows = null
  let busy = false
  let turn = 0
  const draw = () => {
    box.innerHTML = rows.map((a) => rowHtml(a, busy)).join('')
    onRows(rows)
  }
  const put = (row, said = '') => {
    rows = rows.map((a) => (a.id === row.id ? { ...row, said } : a))
    draw()
  }
  /** A connected agent's app side tried, one after another: "Ready", or why not. */
  async function check(mine, only = null) {
    for (const a of rows.filter((x) => x.entry === 'yes' && (!only || x.id === only))) {
      const row = await api(`/api/agents/${a.id}/check`, { method: 'POST', body: '{}' }).catch((err) => ({ ...a, needs: 'server', why: err.message }))
      if (mine !== turn) return
      put(row)
    }
  }
  async function load() {
    const mine = ++turn
    if (!rows) box.innerHTML = `<li class="dim small">${esc(t('Looking for AI apps on this computer…'))}</li>`
    try {
      const got = (await api('/api/agents')).agents
      if (mine !== turn) return
      rows = got
      draw()
      await check(mine)
    } catch (err) {
      if (mine === turn && !rows) box.innerHTML = `<li class="bad-text small">${esc(err.message)}</li>`
    }
  }
  box.addEventListener('click', async (e) => {
    const act = e.target.closest('button[data-act]')?.dataset.act
    const id = e.target.closest('li[data-agent]')?.dataset.agent
    const row = rows?.find((a) => a.id === id)
    if (!act || !row || busy) return
    if (act === 'again') return load()
    busy = true
    const mine = ++turn
    put(row, '')
    let next = row
    let said = ''
    try {
      if (id === 'claude-desktop') {
        const r = await window.scan2cad.addToClaude()
        said = r?.ok ? t('Claude Desktop is asking to install it: say yes there, then press Check again.') : t('Claude Desktop did not open it ({error}). Is Claude Desktop installed? The extension is saved at {file}: open it from there, or add it by hand below.', { error: r?.error ?? '?', file: r?.file ?? '—' })
        next = { ...row, entry: row.entry === 'no' ? 'no' : row.entry }
      } else next = await api(`/api/agents/${id}/${act}`, { method: 'POST', body: '{}' })
    } catch (err) {
      said = err.message
    }
    busy = false
    if (mine === turn) put(next, said)
    box.querySelector(`li[data-agent="${id}"] button`)?.focus()
  })
  return { load, rows: () => rows ?? [] }
}
