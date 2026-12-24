// SPDX-License-Identifier: AGPL-3.0-only
// The cutting plane's box folded to its title (STUDIO.md W9, W11): by itself in a short window, where it would lie over
// the plane's handle, and by a press on its title, which then holds until the window goes from short to tall or back.

import { $ } from '../app/core.js'

/** A window lower than this (px) has no room for the box beside the handle. */
const short = window.matchMedia('(max-height: 760px)')

function fold(folded) {
  $('#cl-plane-body').hidden = folded
  $('#cl-plane-fold').setAttribute('aria-expanded', String(!folded))
}

/** The box opened, where what is in it is needed now: the markers' list, a step being changed. */
export const unfold = () => fold(false)
/** And folded where the view has no room for it beside the slice (K87). */
export const makeRoom = () => $('.clean-low').clientWidth < 620 && fold(true)

export function initFold() {
  fold(short.matches)
  short.addEventListener('change', () => fold(short.matches))
  $('#cl-plane-fold').onclick = () => fold(!$('#cl-plane-body').hidden)
}
