// SPDX-License-Identifier: AGPL-3.0-only
// The grey of the points that have no colour (STUDIO.md W66): light, as it stands on both of the app's own pages; under
// one of Windows' light contrast themes, where the page is white, dark enough to be seen by.

const LIGHT = [0.72, 0.72, 0.74]
const DARK = [0.09, 0.09, 0.1]
const asked = () => [matchMedia('(forced-colors: active)'), matchMedia('(prefers-color-scheme: light)')]

/** The grey for now, red, green and blue as a point's colour holds them (0 to 1, linear). */
export const greyNow = () => (asked().every((m) => m.matches) ? DARK : LIGHT)
/** then(): when the theme changes. */
export const onGrey = (then) => asked().forEach((m) => m.addEventListener('change', then))
