// SPDX-License-Identifier: AGPL-3.0-only
// Where Studio's panels stand (arrange.js, PARITY.md X43), without the page: the
// arrangement as it is kept and read back, the grid it comes to, and which
// place a panel dragged to a point would take.

/** The panels, in the order they stand in one column, each with the places it can take, the usual one first. */
export const PLACES = { lists: ['left', 'right', 'window'], tool: ['view', 'left', 'right', 'window'], dock: ['right', 'left', 'window'] }
const NAMES = Object.keys(PLACES)
const usualOf = (name) => PLACES[name][0]

/** { at: where each stands, back: where each goes when the window they share is closed }. */
export const usual = () => ({ at: Object.fromEntries(NAMES.map((n) => [n, usualOf(n)])), back: Object.fromEntries(NAMES.map((n) => [n, usualOf(n)])) })
export const isUsual = ({ at }) => NAMES.every((n) => at[n] === usualOf(n))

/** An arrangement read from what was kept, whatever that holds. */
export function read(text) {
  let got = null
  try {
    got = JSON.parse(text)
  } catch {
    /* the usual one */
  }
  const out = usual()
  for (const n of NAMES) {
    if (PLACES[n].includes(got?.at?.[n])) out.at[n] = got.at[n]
    if (PLACES[n].includes(got?.back?.[n]) && got.back[n] !== 'window') out.back[n] = got.back[n]
  }
  return out
}

/** One panel put to a place; going to the window, it remembers where it stood. */
export function moved(arr, name, to) {
  if (!PLACES[name]?.includes(to)) return arr
  const from = arr.at[name]
  return { at: { ...arr.at, [name]: to }, back: { ...arr.back, [name]: to === 'window' ? (from === 'window' ? arr.back[name] : from) : to } }
}
/** Without the window: those in it where they stood before. */
export const home = ({ at, back }) => ({ at: Object.fromEntries(NAMES.map((n) => [n, at[n] === 'window' ? back[n] : at[n]])), back })

const WIDTH = { lists: 'var(--st-side, 290px)', tool: '320px', dock: '268px' }
/** How high each stands in a column of two, and of three. */
const HEIGHT = { lists: ['minmax(45%, 1fr)', 'minmax(34%, 1fr)'], tool: ['fit-content(55%)', 'fit-content(36%)'], dock: ['fit-content(50%)', 'fit-content(30%)'] }
/**
 * The grid of the lists, the view and the panels for where each stands now ({ lists, tool, dock }, those in the view, in the
 * window or not shown left out): { columns, rows, areas: name → grid-area, left: how wide all is that stands left of the
 * view, both: whether there is something at both sides }.
 */
export function gridOf(at) {
  const side = (where) => NAMES.filter((n) => at[n] === where)
  const [left, right] = [side('left'), side('right')]
  const wide = (list) => (list.length > 1 ? `max(${list.map((n) => WIDTH[n]).join(', ')})` : list.length ? WIDTH[list[0]] : '0px')
  const grip = (list) => (list.includes('lists') ? '7px' : '0px')
  const most = left.length >= right.length ? left : right
  const areas = { view: '1 / 3 / -1 / 4', grip: `1 / ${right.includes('lists') ? 4 : 2} / -1 / ${right.includes('lists') ? 5 : 3}` }
  for (const [list, col] of [[left, 1], [right, 5]]) list.forEach((n, i) => (areas[n] = list.length < most.length ? `1 / ${col} / -1 / ${col + 1}` : `${i + 1} / ${col} / ${i + 2} / ${col + 1}`))
  return {
    columns: `${wide(left)} ${grip(left)} minmax(0, 1fr) ${grip(right)} ${wide(right)}`,
    // The last one of a column without the lists takes what is left of it.
    rows: most.length > 1 ? most.map((n, i) => (i === most.length - 1 && !most.includes('lists') ? 'minmax(0, 1fr)' : HEIGHT[n][most.length - 2])).join(' ') : 'minmax(0, 1fr)',
    areas,
    left: `calc(${wide(left)} + ${grip(left)})`,
    both: Boolean(left.length && right.length),
  }
}

/** How near the window's edge the tool's box, dragged freely over the view, is taken to a side. */
export const EDGE = 24
/**
 * The place a panel let go at x, y would take, in a window so wide and high. free: the tool's box as it is dragged about
 * over the view, which only the very edge of the window takes to a side.
 */
export function placeAt(name, { x, y }, { width, height }, free = false) {
  if (x < -EDGE || y < -EDGE || x > width + EDGE || y > height + EDGE) return 'window'
  const near = free ? EDGE : 0.24 * width
  if (x < near) return 'left'
  if (x > width - near) return 'right'
  return name === 'tool' ? 'view' : 'window'
}
