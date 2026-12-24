// SPDX-License-Identifier: AGPL-3.0-only
// The mesh steps that make a copy fit where it is printed for (CLEANUP.md
// K90): their numbers in the mesh step form, a bore chosen of those found, a
// body's file sent, and what each did in words. The rest of the form is
// workspace.js's.

import { $, esc } from '../app/core.js'
import { t, tn } from '../i18n.js'
import { lenAsIs, tu } from '../lengths.js'

const fmt = (n) => Number(n).toLocaleString()
const ALONG = [['X', () => 'X'], ['Y', () => 'Y'], ['Z', () => 'Z']]
let bores = []
/** The body files known: those of the steps, and those sent since. */
let bodies = []
/** A hollow made already, whose walls a clearance after it thins on both faces. */
let walled = null
/** The step being changed: its own bore stands first among those to choose. */
let own = null

const boreWords = (b) => tu(b.kind === 'boss' ? 'boss Ø{d} mm at {at}' : 'hole Ø{d} mm at {at}', { d: b.diameter === '?' ? '?' : lenAsIs(+b.diameter.toFixed(2)), at: b.at.map((v) => lenAsIs(+v.toFixed(1))).join(', ') })
const boreChoices = () => [...(own?.at ? [['own', () => boreWords({ kind: 'hole', diameter: own.current ?? '?', at: own.at })]] : []), ...bores.map((b, i) => [String(i), () => boreWords(b)])]

/** The fields of each, as workspace.js's FIELDS are written; bore's and body's as what there is to choose from is now. */
export const fitFields = {
  clearance: [
    ['distance', () => t('Clearance, mm'), 'number', { min: 0.01, max: 10, step: 0.05, value: 0.2 }],
    ['direction', () => t('Which way'), 'select', [['shrink', () => t('every face in')], ['expand', () => t('every face out')]]],
  ],
  hollow: [
    ['thickness', () => t('Wall, mm'), 'number', { min: 0.1, max: 100, step: 0.1, value: 1.2 }],
    ['mode', () => t('How'), 'select', [['hollow', () => t('a closed part hollowed')], ['thicken', () => t('an open surface made a wall')]]],
  ],
  stretch: [
    ['along', () => t('Along'), 'select', ALONG],
    ['amount', () => t('Longer by, mm'), 'number', { min: -10000, max: 10000, step: 0.5, value: 5 }],
    ['at', () => t('Cut at, mm'), 'number', { min: -1e6, max: 1e6, step: 0.5, auto: true }],
  ],
  repeat: [
    ['count', () => t('Units put in'), 'number', { min: -1000, max: 1000, step: 1, value: 1 }],
    ['along', () => t('Along'), 'select', [['', () => t('as found')], ...ALONG]],
  ],
  get bore() {
    const all = boreChoices()
    return all.length
      ? [
          ['bore', () => t('Hole or boss'), 'select', all],
          ['diameter', () => t('New diameter, mm'), 'number', { min: 0.01, max: 10000, step: 0.05, value: own?.diameter ?? bores[0]?.diameter ?? '' }],
          ['mode', () => t('How'), 'select', [['move', () => t('its wall moved')], ['boolean', () => t('material cut or added')]]],
        ]
      : []
  },
  get body() {
    return [
      ...(bodies.length ? [['file', () => t('Body'), 'select', bodies.map((f) => [f, () => f])]] : []),
      ['how', () => t('How'), 'select', [['subtract', () => t('cut away')], ['add', () => t('joined')], ['intersect', () => t('only what both hold')]]],
      ...['X', 'Y', 'Z'].map((a) => [`shift${a}`, () => t('Moved along {axis}, mm', { axis: a }), 'number', { min: -1e6, max: 1e6, step: 0.5, value: 0 }]),
    ]
  },
  scaled: [
    ['percent', () => t('Scale, %'), 'number', { min: 1, max: 10000, step: 5, value: 50 }],
    ['minWall', () => t('Walls at least, mm'), 'number', { min: 0, max: 20, step: 0.1, value: 0.8 }],
    ['minTopBottom', () => t('Tops and bottoms at least, mm'), 'number', { min: 0, max: 20, step: 0.1, value: 0.6 }],
    ['grow', () => t('Thickened on'), 'select', [['hidden', () => t('hidden face')], ['both', () => t('both faces')]]],
  ],
}

export const FIT_WORDS = {
  clearance: () => t('Give it clearance'),
  hollow: () => t('Hollow it to a wall'),
  stretch: () => t('Stretch it at a cut'),
  repeat: () => t('Lengthen a repeating part'),
  bore: () => t('Resize a hole or boss'),
  body: () => t('Cut away or join a body'),
  scaled: () => t('A copy at another scale'),
}

/** What there is to choose from: the mesh's bores, the files of its steps, and the step being changed, if one is. */
export function fitFrom(mesh, params = null) {
  bores = mesh?.current?.bores ?? []
  bodies = [...new Set([...bodies, ...(mesh?.steps ?? []).filter((s) => s.op === 'body').map((s) => s.params.file)])]
  walled = (mesh?.steps ?? []).findLast((s) => s.op === 'hollow' && s.enabled) ?? null
  own = params
}
/** Another cleanup shown: none of the files sent to the one before. */
export const fitForget = () => {
  bodies = []
}

/** A step's numbers as its form has them. */
export function fitShown(op, p) {
  if (!p) return p
  if (op === 'scaled') return { ...p, percent: +(100 * p.factor).toFixed(2) }
  if (op === 'bore') return { ...p, bore: 'own' }
  if (op === 'body') return { ...p, shiftX: p.shift?.[0], shiftY: p.shift?.[1], shiftZ: p.shift?.[2] }
  return p
}

/** The form's numbers as the step takes them; where something is still to choose, that is said. */
export function fitRead(op, p) {
  if (op === 'scaled') {
    const { percent, ...rest } = p
    return { ...rest, factor: percent / 100 }
  }
  if (op === 'bore') {
    const { bore, ...rest } = p
    const b = bore === 'own' ? own : bores[Number(bore)]
    if (!b) throw new Error(t('No round hole or boss was found on the mesh.'))
    return { ...rest, at: b.at, current: bore === 'own' ? own.current : b.diameter }
  }
  if (op === 'body') {
    const { shiftX = 0, shiftY = 0, shiftZ = 0, ...rest } = p
    if (!rest.file) throw new Error(t('Choose the body’s file first.'))
    return { ...rest, shift: [shiftX, shiftY, shiftZ] }
  }
  return p
}

/**
 * What stands with the fields: why there is nothing to choose, the file to send, what a copy is. send(file) → its name
 * once it is with the cleanup, or null where another is shown by then; again(): the form drawn again with it.
 */
export function fitBeside(op, { send, again, fail }) {
  const box = $('#cl-mop-beside')
  box.hidden = !['bore', 'body', 'scaled', 'hollow'].includes(op) && !(['clearance', 'repair'].includes(op) && walled)
  box.innerHTML = ''
  if (op === 'bore' && !boreChoices().length) box.textContent = t('No round hole or boss was found on the mesh.')
  if (op === 'clearance' && walled) box.textContent = t('After the hollow it thins the wall from both faces: put it before that step to keep the wall.')
  if (op === 'repair' && walled) box.textContent = t('After the hollow it can leave the mesh open where a narrow cavity’s sides touch: put it before that step.')
  if (op === 'hollow') box.textContent = t('A hollow with no way out keeps its powder or resin: cut a hole for it.')
  if (op === 'scaled') box.textContent = t('A file of its own, its scale in its name. The mesh here stays the part’s true size.')
  if (op === 'bore') $('#cl-mop-fields [data-f="bore"]')?.addEventListener('change', (e) => ($('#cl-mop-fields [data-f="diameter"]').value = (e.target.value === 'own' ? own : bores[Number(e.target.value)]).diameter))
  $('#cl-mop-add').disabled = (op === 'bore' && !boreChoices().length) || (op === 'body' && !bodies.length)
  if (op !== 'body') return
  box.innerHTML = `<button type="button" class="small">${esc(t('Choose a file'))}</button> ${esc(t('A STEP file, or an STL of at most 4,000 triangles, in place as its file has it.'))}`
  const b = box.querySelector('button')
  b.onclick = () => {
    const pick = Object.assign(document.createElement('input'), { type: 'file', accept: '.step,.stp,.stl' })
    pick.onchange = async () => {
      if (!pick.files[0]) return
      b.disabled = true
      try {
        const name = await send(pick.files[0])
        // Another cleanup is shown by now: the file is with the one it was sent to.
        if (name === null) return
        bodies = [name, ...bodies.filter((f) => f !== name)]
        again()
      } catch (err) {
        b.disabled = false
        fail(err)
      }
    }
    pick.click()
  }
}

/** What one of these did, in a few words; null for the rest to say how many triangles there are after. */
export function fitDid(s, d) {
  if (s.op !== 'scaled' || !d.did?.files) return null
  const { factor, size, closed, thickened, maxMove, short, thinnest, keptThin } = d.did
  const at = { wall: lenAsIs(s.params.minWall), top: lenAsIs(s.params.minTopBottom) }
  return [
    t('{pct} % of the part’s size', { pct: +(100 * factor).toFixed(2) }),
    tu('{size} mm', { size: size.map((v) => lenAsIs(+v.toFixed(2))).join(' × ') }),
    closed ? t('closed') : t('open'),
    thickened
      ? tu('walls the scale left too thin made at least {wall} mm, tops and bottoms {top} mm: their faces moved by up to {by} mm', { ...at, by: lenAsIs(maxMove ?? '?') })
      : factor < 1
        ? t('no wall had to be thickened')
        : null,
    short ? tn(short, '{n} triangle still thinner, with no room to grow', '{n} triangles still thinner, with no room to grow', { n: fmt(short) }) + (thinnest ? ` (${tu('{mm} mm', { mm: lenAsIs(thinnest) })})` : '') : null,
    keptThin ? tn(keptThin, '{n} triangle of a wall thin on the part too, kept as thick as it was there', '{n} triangles of walls thin on the part too, kept as thick as they were there', { n: fmt(keptThin) }) : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** A copy's scale beside its file, '' for the part's own size. */
export const copyNote = (mesh, file) => {
  const d = mesh.current?.steps?.find((x) => x.did?.files?.includes(file))?.did
  return d ? t('{pct} % of the part’s size', { pct: +(100 * d.factor).toFixed(2) }) : ''
}

/** The steps that make the mesh other than the scan, said where it is saved or sent on: '' with none. */
export function fitChanged(mesh) {
  const done = new Set((mesh.current?.steps ?? []).filter((x) => x.did).map((x) => x.id))
  const words = mesh.steps.filter((s) => s.enabled && s.op !== 'scaled' && FIT_WORDS[s.op] && done.has(s.id)).map((s) => FIT_WORDS[s.op]())
  return words.length ? t('The mesh is no longer as scanned. Steps that changed it: {what}.', { what: words.join(', ') }) : ''
}
