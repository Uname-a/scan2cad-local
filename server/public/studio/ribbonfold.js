// SPDX-License-Identifier: AGPL-3.0-only
// The ribbon in a window it is wider than (ribbon.js): the last groups of the
// open tab that do not fit are one button each, with the group's name, and
// their tools stand in its menu. A scrollbar under the ribbon hid them, and
// the names of the groups with them.

import { commandOf } from './commands.js'
import { make, picture, popMenu } from './shell-ui.js'

/** Which groups are shut so that all of them fit in room, the last ones first: a set of their places. groups: [{ open, shut }], how wide each is either way. */
export function toShut(groups, room) {
  const out = new Set()
  let wide = groups.reduce((s, g) => s + g.open, 0)
  for (let i = groups.length - 1; i >= 0 && wide > room; i--) {
    if (groups[i].shut >= groups[i].open) continue
    out.add(i)
    wide += groups[i].shut - groups[i].open
  }
  return out
}

/** The button a shut group is, for a group's name and its tools' buttons. Its menu has them as they are when it opens: one that waits, waits there too. */
export function shutButton(name, tools) {
  const first = commandOf(tools[0].dataset.command)
  const b = make('button', { class: 'st-tool st-shuts', 'aria-haspopup': 'menu', 'aria-label': name, title: name }, picture(first.icon, 24), make('span', {}, name, picture('down', 10)))
  b.onclick = () =>
    popMenu(b, tools.map((x) => ({ label: x.textContent, icon: commandOf(x.dataset.command).icon, title: x.title, off: x.disabled && x.title, run: () => x.click() })), { label: name })
  return b
}

/** The groups in el opened, and those that do not fit shut. */
export function fitGroups(el) {
  const groups = [...el.querySelectorAll('.st-tgroup')]
  const had = groups.find((g) => g.contains(document.activeElement))
  const wide = (shut) => {
    for (const g of groups) g.classList.toggle('st-shut', shut)
    return groups.map((g) => g.getBoundingClientRect().width)
  }
  const shut = wide(true)
  const open = wide(false)
  const pad = getComputedStyle(el)
  const which = toShut(groups.map((_, i) => ({ open: open[i], shut: shut[i] })), el.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight))
  groups.forEach((g, i) => g.classList.toggle('st-shut', which.has(i)))
  // The keyboard was on a button that is put away now, or on one that is no more.
  if (had && document.activeElement?.offsetParent === null) had.querySelector(had.classList.contains('st-shut') ? '.st-shuts' : '[data-command]')?.focus({ preventScroll: true })
}

/** A tool's button on the ribbon, or that of its group where it stands in the menu of one: what opens at it has a place. */
export function toolButton(id) {
  const b = document.querySelector(`#st-tools [data-command="${id}"]`)
  return b?.closest('.st-shut')?.querySelector('.st-shuts') ?? b
}
