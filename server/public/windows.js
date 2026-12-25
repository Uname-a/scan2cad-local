// SPDX-License-Identifier: AGPL-3.0-only
// The windows one page is drawn in. Most have one. Studio's panels can stand in
// a second (studio/arrange.js, PARITY.md X43): what is in it is this page's own,
// run by the same scripts, but found, listened to and asked in another
// document. Here: which documents there are, which of them the person last
// touched, and a dialog opened over that one with the others held meanwhile.

const docs = typeof document === 'undefined' ? [] : [document]
const each = []
let used = docs[0] ?? null

/** Calls fn with every document there is, and with each that comes later. */
export function everyDoc(fn) {
  each.push(fn)
  for (const d of docs) fn(d)
}
if (docs[0]?.addEventListener) everyDoc((d) => ['pointerdown', 'keydown'].forEach((what) => d.addEventListener(what, () => (used = d), true)))

export function docAdded(d) {
  docs.push(d)
  for (const fn of each) fn(d)
}
export function docGone(d) {
  const i = docs.indexOf(d)
  if (i > 0) docs.splice(i, 1)
  if (used === d) used = docs[0]
  hold()
}

/** What is asked next is asked from there: by the desktop app's menu, which presses nothing in the page. */
export const useDoc = (d) => (used = d)
/** The document the person last pressed a key or a button in: where a menu, a question or a message belongs. */
export const usedDoc = () => used
/** Where the keyboard is, in that document. */
export const focused = () => used.activeElement
/** Where the keyboard is in the document an element stands in. */
export const focusBy = (el) => el.ownerDocument.activeElement
/** The first match in any of the windows. */
export function find(sel) {
  for (const d of docs) {
    const el = d.querySelector(sel)
    if (el) return el
  }
  return null
}
export const findAll = (sel) => docs.flatMap((d) => [...d.querySelectorAll(sel)])

// ---- dialogs

const over = new Set()
/** While a dialog is open in one window the others wait: a dialog holds only its own. */
function hold() {
  for (const d of docs) if (d.body) d.body.inert = [...over].some((x) => x.open && x.ownerDocument !== d)
}
/** A dialog opened, as showModal() does, in the window the person is in. */
export function openOver(dlg) {
  if (dlg.ownerDocument !== used) used.body.append(dlg)
  dlg.showModal()
  if (docs.length < 2) return
  over.add(dlg)
  hold()
  dlg.addEventListener('close', () => (over.delete(dlg), hold()), { once: true })
}
/** The topmost dialog open in the window the person is in, or its page: what a message stands in. */
export const hostNow = () => [...used.querySelectorAll('dialog[open]')].filter((d) => d.matches(':modal')).at(-1) ?? used.body
