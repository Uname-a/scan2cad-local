// SPDX-License-Identifier: AGPL-3.0-only
// Photos of a part for the AI model (ROADMAP.md A10; server photos.js), as the
// person gives them: dropped, pasted or picked, each with what it shows and a
// line of their own. The same field stands in New scan, in the look at a scan
// before it runs, under "Ask for a change", and in Studio.
//
// A field either holds the photos until they are sent with a scan or a change
// (send), or, on a job there is already, keeps each as it is given (job).
// photoWords, photoKind and withScan need no page: the tests read them as they are.

import { mark, t, tn } from './i18n.js'

/** As the service has them (server photos.js). */
export const MOST = 8
const MAX_BYTES = 25 * 1024 * 1024

const SHOWS = [
  ['now', mark('The part as it was scanned')],
  ['before', mark('Before it broke, or one like it')],
  ['side', mark('A side the scan missed')],
]

/** A picture by its first bytes, as the service reads it: a name says nothing. '' for none the app takes. */
export function photoKind(b) {
  const at = (from, s) => [...s].every((c, i) => b[from + i] === c.charCodeAt(0))
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
  if (b[0] === 0x89 && at(1, 'PNG')) return 'png'
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'webp'
  if (at(4, 'ftyp') && ['heic', 'heix', 'heif', 'hevc', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1', 'avif', 'avis'].some((x) => at(8, x))) return 'heic'
  return ''
}

/** Why a file cannot be one of the photos, in words; '' where it can. */
async function whyNot(file) {
  if (file.size > MAX_BYTES) return t('{name} is over {mb} MB: save it smaller and give that.', { name: file.name, mb: MAX_BYTES / 1024 / 1024 })
  const kind = photoKind(new Uint8Array(await file.slice(0, 16).arrayBuffer()))
  if (kind === 'heic') return t('{name} is a HEIC photo, as an iPhone takes them, which the app cannot read. Save it as JPEG and give that: on the iPhone, Settings › Camera › Formats › Most Compatible, or send it to yourself by e-mail.', { name: file.name })
  return kind ? '' : t('{name} is not a photo the app reads: give a JPEG, a PNG or a WebP.', { name: file.name })
}

export const isPhotoName = (name) => /\.(jpe?g|png|webp|hei[cf])$/i.test(name)
/** Whether pictures beside scans of these names may be textures of one of them, not photos (server photos.js has the same). */
export const mayBeTextured = (names) => names.some((n) => /\.(obj|mtl|ply|gltf|glb|3mf|wrl)$/i.test(n))

const stem = (n) => n.replace(/\.[^.]+$/, '').toLowerCase()
/** Whether a photo's file goes with a scan by its name: "bracket.jpg", "bracket 2.jpg", with bracket.stl; the only scan has them all. */
export const withScan = (photo, scan, scans) => {
  const of = (s) => stem(photo).startsWith(stem(s)) && !/^[\p{L}\p{N}]/u.test(stem(photo).slice(stem(s).length))
  if (scans.length === 1) return true
  const best = scans.filter(of).sort((a, b) => stem(b).length - stem(a).length)[0]
  return best === scan
}

/**
 * What is said beside the photos: where they go, and what they are for (whichmodel.js photosGoTo). by: 'none' (no AI model makes it), 'external' (the
 * person's own agent), 'local' (a model on this computer) or 'cloud'; model: its label; also: a paid model that may carry on after it; sees: whether it is set up to look at pictures.
 */
export function photoWords({ by, model = '', also = '', sees = true, change = false }) {
  if (by === 'none') return change ? '' : t('No AI model makes this part, and only one can look at photos: they are kept with the part.')
  if (by === 'external') return t('Your own AI agent is shown them, and they go to its provider, without the place, time and camera in their files.')
  if (!sees) return t('{model} is set up without vision: it is told what you write of a photo, and does not see it.', { model })
  const for_ = t('They say what is there where the scan did not see; sizes still come from the scan.')
  if (by === 'local') return `${also ? t('They stay on this computer unless {model} carries on as the fallback: then they go to its provider, without the place, time and camera in their files.', { model: also }) : t('They stay on this computer.')} ${for_}`
  return `${t('They go to the provider of {model}, without the place, time and camera in their files.', { model })} ${for_}`
}

const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (k === 'text') e.textContent = v
    else if (k.startsWith('on')) e[k] = v
    else if (v === true) e.setAttribute(k, '')
    else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, v)
  }
  e.append(...kids.filter(Boolean))
  return e
}

/** One photo to the service: its record there. */
async function put(job, p, change = false) {
  const q = new URLSearchParams({ shows: p.shows, note: p.note, ...(change ? { change: '1' } : {}) })
  const r = await fetch(`/api/jobs/${job}/photos?${q}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: p.file })
  const b = await r.json().catch(() => null)
  if (!r.ok) throw new Error(b?.error ?? r.statusText)
  return b.photo
}
/** A job's photo changed ({ shows, note }) or, without a patch, taken away. */
async function change(job, id, patch) {
  const r = await fetch(`/api/jobs/${job}/photos/${id}`, patch ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) } : { method: 'DELETE' })
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? r.statusText)
}

/**
 * The field, in root. fail(err): says what went wrong; words(): the line under the photos (photoWords); changed(): told of
 * every change. What it gives: { add(files, { shows }), pick({ shows }), list(), count, clear(), show(job): the job's own from
 * here on, send(job, photos, { change }): those held, to a job: their ids, unsend(job, ids), draw() }.
 */
export function photoField(root, { fail, words = () => '', changed = () => {} }) {
  let list = [] // { file, url, shows, note } held, or a job's { id, shows, note }
  let job = null
  let shows = 'now'
  const input = el('input', { type: 'file', multiple: true, hidden: true, accept: 'image/jpeg,image/png,image/webp,.heic,.heif', 'aria-label': t('Photos of the part') })
  const rows = el('ul', { class: 'photo-list' })
  const add = el('button', { type: 'button', class: 'link photo-add', onclick: () => pick() })
  const note = el('p', { class: 'dim small photo-note' })
  root.classList.add('photo-field')
  root.setAttribute('role', 'group')
  root.setAttribute('aria-label', t('Photos of the part'))
  root.replaceChildren(rows, add, input, note)

  const src = (p) => (p.id ? `/api/jobs/${job}/photos/${p.id}` : (p.url ??= URL.createObjectURL(p.file)))
  const drop = (p) => p.url && URL.revokeObjectURL(p.url)
  const done = () => {
    draw()
    changed()
  }
  /** What the person says of a photo, kept with the job where it has one. */
  const say = (p, patch) => {
    Object.assign(p, patch)
    if (p.id) change(job, p.id, patch).catch(fail)
    changed()
  }

  function draw() {
    rows.hidden = !list.length
    rows.replaceChildren(
      ...list.map((p, i) => {
        const n = i + 1
        const sel = el('select', { 'aria-label': t('What photo {n} shows', { n }), onchange: (e) => say(p, { shows: e.target.value }) }, ...SHOWS.map(([v, w]) => el('option', { value: v, text: t(w) })))
        sel.value = p.shows
        const say1 = el('input', { type: 'text', maxlength: '300', 'aria-label': t('What to look at in photo {n}', { n }), placeholder: t('What to look at in it (optional)'), onchange: (e) => say(p, { note: e.target.value.trim() }) })
        say1.value = p.note
        const img = el('img', { src: src(p), alt: t('Photo {n}', { n }), loading: 'lazy' })
        return el('li', {}, img, el('span', { class: 'photo-says' }, sel, say1), el('button', { type: 'button', class: 'ghost small', 'aria-label': t('Take photo {n} away', { n }), text: '✕', onclick: () => take(p) }))
      }),
    )
    add.textContent = list.length ? t('Add another photo') : t('Add photos of the part')
    add.hidden = list.length >= MOST
    const said = list.length ? words() : ''
    note.hidden = !said
    note.textContent = said
  }

  async function take(p) {
    try {
      if (p.id) await change(job, p.id)
      drop(p)
      list = list.filter((x) => x !== p)
      done()
      add.focus()
    } catch (err) {
      fail(err)
    }
  }

  /** Files given: those that are photos are taken, each other one is said. */
  async function give(files, more = {}) {
    const wrong = []
    for (const file of files) {
      const why = list.length >= MOST ? tn(MOST, 'The AI model is given {n} photo at most.', 'The AI model is given {n} photos at most.') : await whyNot(file)
      if (why) {
        if (!wrong.includes(why)) wrong.push(why)
        continue
      }
      const p = { file, shows: more.shows ?? 'now', note: '' }
      const to = job
      try {
        const kept = to ? { ...(await put(to, p)) } : p
        // Another part shown while it was sent: it is that one's.
        if (to === job) list.push(kept)
      } catch (err) {
        wrong.push(`${file.name}: ${err.message}`)
      }
    }
    done()
    if (wrong.length) fail(new Error(wrong.join(' ')))
  }

  function pick(more = {}) {
    shows = more.shows ?? 'now'
    input.value = ''
    input.click()
  }
  input.onchange = () => give([...input.files], { shows })
  root.addEventListener('dragover', (e) => {
    if (![...(e.dataTransfer?.types ?? [])].includes('Files')) return
    e.preventDefault()
    e.stopPropagation()
    root.classList.add('over')
  })
  root.addEventListener('dragleave', () => root.classList.remove('over'))
  root.addEventListener('drop', (e) => {
    e.preventDefault()
    // Not a scan for the window under it.
    e.stopPropagation()
    root.classList.remove('over')
    document.body.classList.remove('dragging')
    give([...(e.dataTransfer?.files ?? [])])
  })
  draw()

  return {
    add: give,
    pick,
    draw,
    list: () => list,
    get count() {
      return list.length
    },
    clear() {
      list.forEach(drop)
      list = []
      draw()
    },
    show(id, photos) {
      list.forEach(drop)
      job = id
      list = (photos ?? []).filter((p) => !p.change).map((p) => ({ ...p }))
      draw()
    },
    async send(id, photos = list, opts = {}) {
      const ids = []
      try {
        for (const p of photos) ids.push((await put(id, p, opts.change)).id)
      } catch (err) {
        await this.unsend(id, ids)
        throw err
      }
      return ids
    },
    /** Those sent with a change that was not taken, away again: they are still held here. */
    async unsend(id, ids) {
      for (const x of ids) await change(id, x).catch(() => {})
    },
  }
}

/** Pictures pasted while one of these fields is on the page go to it: [{ over: the element the paste is made in, field, on(): whether one made anywhere else is its too }]. */
export function pastePhotos(places) {
  document.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'))
    if (!files.length) return
    const at = places.find(({ over }) => over.contains(e.target)) ?? places.find(({ on }) => on())
    if (!at) return
    e.preventDefault()
    at.field.add(files)
  })
}
