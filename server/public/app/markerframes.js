// SPDX-License-Identifier: AGPL-3.0-only
// Marker frames kept by name (CAPTURE.md Y80; server capture/markerframes.js):
// a scan's markers kept as a mat's or a fixture's, a marker that has come off
// taken away, and the frame's origin set by picking markers in the 3D view
// (markerview.js). Scans made on a kept frame are placed on it by themselves.

import { $, api, esc } from './core.js'
import { t, tn } from '../i18n.js'
import { ask, fail, notify } from '../ui.js'

const AT = '/api/scanners/markerframes'

/** The kept frames under the scanner's heading, each opened by its name. */
export async function renderFrames() {
  const { frames } = await api(AT).catch(() => ({ frames: [] }))
  $('#mf-kept').hidden = !frames.length
  $('#mf-kept').innerHTML = frames.length ? `${esc(t('Marker frames:'))} ${frames.map((f) => `<button type="button" class="link small" data-frame="${esc(f.id)}" title="${esc(tn(f.count, '{n} marker', '{n} markers', { n: f.count }))}">${esc(f.name)}</button>`).join(' ')}` : ''
}

/** A scan's markers kept under a name asked for, then shown. */
export async function keepFrame(s) {
  const name = await ask(t('Keep the markers of {name} for the scans after it. What is the mat or the fixture called?', { name: s.project.name }), { input: '', ok: t('Keep them') })
  if (!name?.trim()) return
  const f = await api(AT, { method: 'POST', body: JSON.stringify({ addon: s.addon, project: s.project.id, name }) })
  await renderFrames()
  await showFrame(f)
}

/** A frame in the marker view: each marker numbered, and what can be done with the one picked. */
export async function showFrame(f) {
  const r = { markerMm: 6, dots: f.markers.map((m) => [...m.p, 0]), findings: f.markers.map((m, i) => ({ kind: 'marker', ids: [i], at: m.p, say: { key: '{x}, {y}, {z}', vars: Object.fromEntries(['x', 'y', 'z'].map((k, a) => [k, m.p[a].toFixed(1)])) } })) }
  const picks = { at: null, x: null, flat: null }
  const change = async (body) => {
    const next = await api(`${AT}/${f.id}`, { method: 'POST', body: JSON.stringify(body) })
    await renderFrames()
    await showFrame(next)
  }
  const say = (el) => {
    const n = (i) => (i === null ? '—' : i + 1)
    el.querySelector('[data-mf="said"]').textContent = t('Origin: marker {at}. Along X: {x}. In the flat: {flat}.', { at: n(picks.at), x: n(picks.x), flat: n(picks.flat) })
    el.querySelector('[data-mf="set"]').disabled = picks.at === null
  }
  const { showLayout } = await import('./markerview.js')
  await showLayout(null, r, {
    title: t('Marker frame {name}', { name: f.name }),
    key: [{ grade: 0, say: tn(f.markers.length, '{n} marker', '{n} markers', { n: f.markers.length }) }],
    tools: {
      html: `<p class="dim">${esc(t('Scans made on it are placed on it by themselves: six markers in common at least. Pick a marker, then what it is.'))}</p>
        <p class="row"><button type="button" class="small ghost" data-mf="at">${esc(t('Origin'))}</button><button type="button" class="small ghost" data-mf="x">${esc(t('Along X'))}</button><button type="button" class="small ghost" data-mf="flat" title="${esc(t('A third marker in the plane Z = 0. None: the markers’ own flat.'))}">${esc(t('In the flat'))}</button></p>
        <p data-mf="said"></p>
        <p class="row"><button type="button" class="small" data-mf="set">${esc(t('Set the origin'))}</button><button type="button" class="link small" data-mf="drop">${esc(t('Take the marker away'))}</button><button type="button" class="link small danger" data-mf="forget">${esc(t('Forget this frame'))}</button></p>`,
      ready: say,
      click: async (what, picked, el) => {
        try {
          if (what === 'set') return await change({ origin: picks })
          if (what === 'forget') {
            if (!(await ask(t('Forget the marker frame {name}? Scans already placed on it stay as they are.', { name: f.name }), { ok: t('Forget it') }))) return
            await api(`${AT}/${f.id}`, { method: 'DELETE' })
            $('#ml-dlg').close()
            return await renderFrames()
          }
          if (picked < 0) return notify(t('Pick a marker first: click its number.'), { bad: true })
          if (what === 'drop') return await change({ drop: [picked] })
          for (const k of Object.keys(picks)) if (picks[k] === picked) picks[k] = null
          picks[what] = picked
          say(el)
        } catch (err) {
          fail(err)
        }
      },
    },
  })
}

$('#mf-kept').onclick = (e) => {
  const b = e.target.closest('[data-frame]')
  if (b) api(`${AT}/${b.dataset.frame}`).then(showFrame).catch(fail)
}
